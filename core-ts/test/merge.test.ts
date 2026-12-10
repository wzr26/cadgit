import { describe, expect, it } from 'vitest';

import {
  CoreError,
  mergeSnapshots,
  validateSnapshot,
  type LayerInfo,
  type Snapshot,
} from '../src/index.js';

const PROPS_A = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };
const PROPS_B = { color: 'aci:3', linetype: 'dashed', lineweight: 'lw:25' };

const LAYERS: Record<string, LayerInfo> = {
  A: { name: 'A', props: PROPS_A },
  B: { name: 'B', props: PROPS_A },
  C: { name: 'C', props: PROPS_B },
};

const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_2 = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_3 = 'cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';

const BLOB_0 = '0'.repeat(64);
const BLOB_1 = '1'.repeat(64);
const BLOB_2 = '2'.repeat(64);

function snapshot(
  objects: Record<string, { layer: string; blob: string }>,
  layers: Record<string, LayerInfo> = LAYERS,
): Snapshot {
  return { layers, objects };
}

describe('mergeSnapshots - quy tac 3 chiều (spec/protocol.md §6.2)', () => {
  it('o = t: ket qua bang o', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const result = mergeSnapshots(base, ours, ours);
    expect(result.merged.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_1 });
    expect(result.conflicts).toEqual([]);
  });

  it('o = b: ket qua bang t', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = base;
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.merged.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_1 });
    expect(result.conflicts).toEqual([]);
  });

  it('t = b: ket qua bang o', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = base;
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.merged.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_1 });
    expect(result.conflicts).toEqual([]);
  });
});

describe('mergeSnapshots - phan loai xung dot (spec/protocol.md §6.3)', () => {
  it('add-add: hai ben cung them mot oid khac noi dung', () => {
    const base = snapshot({});
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]?.kind).toBe('add-add');
    expect(result.conflicts[0]?.oid).toBe(OID_1);
    // merged giu trang thai cua ours.
    expect(result.merged.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_1 });
  });

  it('delete-edit: ours xoa, theirs sua', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({});
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.conflicts[0]?.kind).toBe('delete-edit');
    expect(result.merged.objects[OID_1]).toBeUndefined();
  });

  it('edit-delete: theirs xoa, ours sua', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({});
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.conflicts[0]?.kind).toBe('edit-delete');
    expect(result.merged.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_1 });
  });

  it('edit-edit: hai ben sua blob khac nhau', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.conflicts[0]?.kind).toBe('edit-edit');
    expect(result.merged.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_1 });
  });

  it('layer-layer: hai ben chuyen sang hai layer khac nhau', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'B', blob: BLOB_0 } });
    const theirs = snapshot({ [OID_1]: { layer: 'C', blob: BLOB_0 } });
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.conflicts[0]?.kind).toBe('layer-layer');
    expect(result.merged.objects[OID_1]).toEqual({ layer: 'B', blob: BLOB_0 });
  });

  it('ca blob va layer cung xung dot thi dung edit-edit', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'B', blob: BLOB_1 } });
    const theirs = snapshot({ [OID_1]: { layer: 'C', blob: BLOB_2 } });
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.conflicts[0]?.kind).toBe('edit-edit');
  });

  it('cung xoa: khong xung dot', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const empty = snapshot({});
    const result = mergeSnapshots(base, empty, empty);
    expect(result.conflicts).toEqual([]);
    expect(result.merged.objects[OID_1]).toBeUndefined();
  });

  it('cung sua giong nhau: khong xung dot', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const side = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const result = mergeSnapshots(base, side, side);
    expect(result.conflicts).toEqual([]);
    expect(result.merged.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_1 });
  });

  it('cung chuyen layer giong nhau: khong xung dot', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const side = snapshot({ [OID_1]: { layer: 'B', blob: BLOB_0 } });
    const result = mergeSnapshots(base, side, side);
    expect(result.conflicts).toEqual([]);
    expect(result.merged.objects[OID_1]).toEqual({ layer: 'B', blob: BLOB_0 });
  });

  it('them o oid khac: khong xung dot', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({
      [OID_1]: { layer: 'A', blob: BLOB_0 },
      [OID_2]: { layer: 'A', blob: BLOB_1 },
    });
    const theirs = snapshot({
      [OID_1]: { layer: 'A', blob: BLOB_0 },
      [OID_3]: { layer: 'B', blob: BLOB_2 },
    });
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.conflicts).toEqual([]);
    expect(Object.keys(result.merged.objects).sort()).toEqual([OID_1, OID_2, OID_3]);
  });
});

describe('mergeSnapshots - kich ban S20 (spec/protocol.md §6.3)', () => {
  it('chuyen layer va sua noi dung: KHONG xung dot', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'B', blob: BLOB_0 } });
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.conflicts).toEqual([]);
    expect(result.merged.objects[OID_1]).toEqual({ layer: 'B', blob: BLOB_1 });
  });
});

describe('mergeSnapshots - layer (spec/protocol.md §6.4)', () => {
  it('layer moi o mot ben: them vao ket qua', () => {
    const base = snapshot({}, { A: LAYERS.A! });
    const ours = snapshot({}, { A: LAYERS.A!, B: LAYERS.B! });
    const theirs = snapshot({}, { A: LAYERS.A! });
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.conflicts).toEqual([]);
    expect(Object.keys(result.merged.layers).sort()).toEqual(['A', 'B']);
  });

  it('layer moi o ca hai ben voi info giong nhau: khong xung dot', () => {
    const base = snapshot({}, { A: LAYERS.A! });
    const side = snapshot({}, { A: LAYERS.A!, B: LAYERS.B! });
    const result = mergeSnapshots(base, side, side);
    expect(result.conflicts).toEqual([]);
    expect(Object.keys(result.merged.layers).sort()).toEqual(['A', 'B']);
  });

  it('layer doi thuoc tinh o ca hai ben: xung dot layer-props', () => {
    const base = snapshot({}, { A: LAYERS.A! });
    const ours = snapshot({}, { A: { name: 'A', props: PROPS_B } });
    const theirs = snapshot({}, { A: { name: 'A', props: { ...PROPS_A, color: 'rgb:1,2,3' } } });
    const result = mergeSnapshots(base, ours, theirs);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]?.kind).toBe('layer-props');
    expect(result.conflicts[0]?.oid).toBeNull();
    expect(result.conflicts[0]?.layer).toBe('A');
    // merged giu thuoc tinh cua ours.
    expect(result.merged.layers.A?.props.color).toBe(PROPS_B.color);
  });

  it('layer bi gos khoi theo doi o mot ben: invalid_snapshot', () => {
    const base = snapshot({}, { A: LAYERS.A!, B: LAYERS.B! });
    const ours = snapshot({}, { A: LAYERS.A! });
    const theirs = snapshot({}, { A: LAYERS.A!, B: LAYERS.B! });
    try {
      mergeSnapshots(base, ours, theirs);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('invalid_snapshot');
    }
  });
});

describe('mergeSnapshots - khong sua snapshot dau vao', () => {
  it('dau vao giong nguyen sau khi merge', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'B', blob: BLOB_1 } });
    const theirs = snapshot({ [OID_1]: { layer: 'C', blob: BLOB_2 } });
    const baseCopy = JSON.stringify(base);
    const oursCopy = JSON.stringify(ours);
    const theirsCopy = JSON.stringify(theirs);
    mergeSnapshots(base, ours, theirs);
    expect(JSON.stringify(base)).toBe(baseCopy);
    expect(JSON.stringify(ours)).toBe(oursCopy);
    expect(JSON.stringify(theirs)).toBe(theirsCopy);
  });
});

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

const RANDOM_OIDS: string[] = [];
for (let i = 0; i < 24; i += 1) {
  const hex = '0123456789abcdef';
  let out = '';
  for (let j = 0; j < 32; j += 1) {
    if (j === 12) out += '4';
    else if (j === 16) out += hex[8 + (i % 4)];
    else out += hex[(i * 7 + j) % 16];
  }
  RANDOM_OIDS.push(`${out.slice(0, 8)}-${out.slice(8, 12)}-${out.slice(12, 16)}-${out.slice(16, 20)}-${out.slice(20)}`);
}

const RANDOM_LAYERS: Record<string, LayerInfo> = {
  A: { name: 'A', props: PROPS_A },
  B: { name: 'B', props: PROPS_A },
  C: { name: 'C', props: PROPS_B },
};

function blobOf(seed: number): string {
  return seed.toString(16).padStart(64, '0');
}

/** Tao snapshot ngau nhien: khong bao gio xoa layer (phiên bản 1 khong cho phep). */
function randomSide(random: () => number, base: Snapshot, salt: number): Snapshot {
  const objects: Record<string, { layer: string; blob: string }> = { ...base.objects };
  const layerKeys = Object.keys(RANDOM_LAYERS);

  for (const oid of RANDOM_OIDS) {
    const roll = random();
    if (roll < 0.1) {
      // them moi
      if (!(oid in objects)) {
        objects[oid] = {
          layer: layerKeys[Math.floor(random() * layerKeys.length)] ?? 'A',
          blob: blobOf(salt + Math.floor(random() * 1000)),
        };
      }
    } else if (roll < 0.2) {
      // xoa
      delete objects[oid];
    } else if (roll < 0.45) {
      // sua noi dung
      if (oid in objects) {
        objects[oid] = { ...objects[oid]!, blob: blobOf(salt + Math.floor(random() * 1000)) };
      }
    } else if (roll < 0.6) {
      // chuyen layer
      if (oid in objects) {
        objects[oid] = {
          ...objects[oid]!,
          layer: layerKeys[Math.floor(random() * layerKeys.length)] ?? 'A',
        };
      }
    }
  }

  return { layers: RANDOM_LAYERS, objects };
}

/** Kiem tra mot oid khong xung dot co tuan quy tac 6.2 (theo TUNG thanh phan). */
function expectRule62(
  base: Snapshot,
  ours: Snapshot,
  theirs: Snapshot,
  merged: Snapshot,
  oid: string,
): void {
  const b = base.objects[oid];
  const o = ours.objects[oid];
  const t = theirs.objects[oid];
  const m = merged.objects[oid];

  // "Vang" cung la mot gia tri.
  const same = (x: string | undefined, y: string | undefined): boolean =>
    x === undefined || y === undefined ? x === y : x === y;

  // Quy tac 6.2 ap dung cho TUNG thanh phan.
  const mergeComponent = (
    bv: string | undefined,
    ov: string | undefined,
    tv: string | undefined,
  ): string | undefined => {
    if (same(ov, tv)) return ov;
    if (same(ov, bv)) return tv;
    if (same(tv, bv)) return ov;
    return undefined; // xung dot
  };

  const layer = mergeComponent(b?.layer, o?.layer, t?.layer);
  const blob = mergeComponent(b?.blob, o?.blob, t?.blob);

  if (layer === undefined || blob === undefined) {
    // Khong xung dot thi khong the xay ra; neu xung dot thi merged giu ours.
    expect(m).toEqual(o === undefined ? undefined : { layer: o.layer, blob: o.blob });
    return;
  }

  expect(m).toEqual({ layer, blob });
}

describe('mergeSnapshots - thuoc tinh ngau nhien (bước 4)', () => {
  const RANDOM_ROUNDS = 500;

  it(`(a) merge(b, x, x) = x va khong xung dot (${RANDOM_ROUNDS} ca)`, () => {
    const random = makeRandom(20261022);
    for (let round = 0; round < RANDOM_ROUNDS; round += 1) {
      const base = randomSide(random, { layers: RANDOM_LAYERS, objects: {} }, round * 31);
      const x = randomSide(random, base, round * 31 + 7);
      const result = mergeSnapshots(base, x, x);
      expect(result.conflicts, `vong ${round}`).toEqual([]);
      expect(result.merged.objects, `vong ${round}`).toEqual(x.objects);
      expect(result.merged.layers, `vong ${round}`).toEqual(x.layers);
    }
  });

  it(`(b) merge(b, b, t) = t (${RANDOM_ROUNDS} ca)`, () => {
    const random = makeRandom(20261023);
    for (let round = 0; round < RANDOM_ROUNDS; round += 1) {
      const base = randomSide(random, { layers: RANDOM_LAYERS, objects: {} }, round * 37);
      const t = randomSide(random, base, round * 37 + 11);
      const result = mergeSnapshots(base, base, t);
      expect(result.merged.objects, `vong ${round}`).toEqual(t.objects);
      expect(result.merged.layers, `vong ${round}`).toEqual(t.layers);
    }
  });

  it(`(c) merge(b, o, b) = o (${RANDOM_ROUNDS} ca)`, () => {
    const random = makeRandom(20261024);
    for (let round = 0; round < RANDOM_ROUNDS; round += 1) {
      const base = randomSide(random, { layers: RANDOM_LAYERS, objects: {} }, round * 41);
      const o = randomSide(random, base, round * 41 + 13);
      const result = mergeSnapshots(base, o, base);
      expect(result.merged.objects, `vong ${round}`).toEqual(o.objects);
      expect(result.merged.layers, `vong ${round}`).toEqual(o.layers);
    }
  });

  it(`(d) moi oid khong xung dot deu tuan quy tac 6.2 (${RANDOM_ROUNDS} ca)`, () => {
    const random = makeRandom(20261025);
    for (let round = 0; round < RANDOM_ROUNDS; round += 1) {
      const base = randomSide(random, { layers: RANDOM_LAYERS, objects: {} }, round * 43);
      const ours = randomSide(random, base, round * 43 + 17);
      const theirs = randomSide(random, base, round * 43 + 19);
      const result = mergeSnapshots(base, ours, theirs);
      const conflicted = new Set(result.conflicts.map((conflict) => conflict.oid));
      for (const oid of Object.keys(result.merged.objects)) {
        if (conflicted.has(oid)) continue;
        expectRule62(base, ours, theirs, result.merged, oid);
      }
    }
  });

  it(`(e) merged luon la snapshot hop le (${RANDOM_ROUNDS} ca)`, () => {
    const random = makeRandom(20261026);
    for (let round = 0; round < RANDOM_ROUNDS; round += 1) {
      const base = randomSide(random, { layers: RANDOM_LAYERS, objects: {} }, round * 47);
      const ours = randomSide(random, base, round * 47 + 23);
      const theirs = randomSide(random, base, round * 47 + 29);
      const result = mergeSnapshots(base, ours, theirs);
      expect(() => validateSnapshot(result.merged), `vong ${round}`).not.toThrow();
    }
  });
});

describe('mergeSnapshots - thoi gian', () => {
  it('gop hai snapshot 10.000 object voi 100 thay doi moi ben duoi 500 ms', () => {
    const layers: Record<string, LayerInfo> = { A: LAYERS.A!, B: LAYERS.B! };
    const objects: Record<string, { layer: string; blob: string }> = {};
    for (let i = 0; i < 10000; i += 1) {
      objects[RANDOM_OIDS[i % RANDOM_OIDS.length]!] = { layer: 'A', blob: blobOf(i) };
    }
    const base: Snapshot = { layers, objects };

    const oursObjects: Record<string, { layer: string; blob: string }> = { ...objects };
    const theirsObjects: Record<string, { layer: string; blob: string }> = { ...objects };
    for (let i = 0; i < 100; i += 1) {
      const oid = RANDOM_OIDS[i % RANDOM_OIDS.length]!;
      oursObjects[oid] = { layer: 'A', blob: blobOf(900000 + i) };
      theirsObjects[oid] = { layer: 'B', blob: blobOf(800000 + i) };
    }
    const ours: Snapshot = { layers, objects: oursObjects };
    const theirs: Snapshot = { layers, objects: theirsObjects };

    const start = performance.now();
    const result = mergeSnapshots(base, ours, theirs);
    const elapsed = performance.now() - start;
    // eslint-disable-next-line no-console
    console.log(`merge 10000 object: ${elapsed.toFixed(1)} ms, ${result.conflicts.length} xung dot`);
    expect(elapsed).toBeLessThan(500);
  });
});

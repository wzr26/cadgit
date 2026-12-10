import { describe, expect, it } from 'vitest';

import {
  CoreError,
  mergeSnapshots,
  resolveConflict,
  type Conflict,
  type Snapshot,
} from '../src/index.js';

const PROPS_A = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };
const LAYERS = {
  A: { name: 'A', props: PROPS_A },
  B: { name: 'B', props: PROPS_A },
  C: { name: 'C', props: PROPS_A },
};

const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_NEW = 'cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';

const BLOB_0 = '0'.repeat(64);
const BLOB_1 = '1'.repeat(64);
const BLOB_2 = '2'.repeat(64);

function snapshot(objects: Record<string, { layer: string; blob: string }>): Snapshot {
  return { layers: LAYERS, objects };
}

function firstConflict(base: Snapshot, ours: Snapshot, theirs: Snapshot): Conflict {
  const result = mergeSnapshots(base, ours, theirs);
  const conflict = result.conflicts[0];
  if (conflict === undefined) throw new Error('khong co xung dot');
  return conflict;
}

describe('resolveConflict (spec/protocol.md §6.9)', () => {
  it('keep-ours: giu nguy trang thai ours', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
    const merged = mergeSnapshots(base, ours, theirs);
    const conflict = merged.conflicts[0];
    expect(conflict).toBeDefined();
    const resolved = resolveConflict(merged.merged, conflict!, 'keep-ours');
    expect(resolved.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_1 });
  });

  it('take-theirs: thay bang trang thai theirs', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
    const merged = mergeSnapshots(base, ours, theirs);
    const resolved = resolveConflict(merged.merged, merged.conflicts[0]!, 'take-theirs');
    expect(resolved.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_2 });
  });

  it('take-theirs khi theirs xoa: object bi xoa khoi ket qua', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({});
    const merged = mergeSnapshots(base, ours, theirs);
    expect(merged.conflicts[0]?.kind).toBe('edit-delete');
    const resolved = resolveConflict(merged.merged, merged.conflicts[0]!, 'take-theirs');
    expect(resolved.objects[OID_1]).toBeUndefined();
  });

  it('keep-both voi edit-edit: them object moi', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
    const merged = mergeSnapshots(base, ours, theirs);
    const resolved = resolveConflict(merged.merged, merged.conflicts[0]!, 'keep-both', OID_NEW);
    expect(resolved.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_1 });
    expect(resolved.objects[OID_NEW]).toEqual({ layer: 'A', blob: BLOB_2 });
  });

  it('keep-both voi layer-layer: them object moi o layer cua theirs', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'B', blob: BLOB_0 } });
    const theirs = snapshot({ [OID_1]: { layer: 'C', blob: BLOB_0 } });
    const merged = mergeSnapshots(base, ours, theirs);
    expect(merged.conflicts[0]?.kind).toBe('layer-layer');
    const resolved = resolveConflict(merged.merged, merged.conflicts[0]!, 'keep-both', OID_NEW);
    // merged giu trang thai cua ours (layer B), them object moi o layer cua theirs (C).
    expect(resolved.objects[OID_1]).toEqual({ layer: 'B', blob: BLOB_0 });
    expect(resolved.objects[OID_NEW]).toEqual({ layer: 'C', blob: BLOB_0 });
  });

  it('keep-both voi add-add: them object moi', () => {
    const base = snapshot({});
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
    const merged = mergeSnapshots(base, ours, theirs);
    expect(merged.conflicts[0]?.kind).toBe('add-add');
    const resolved = resolveConflict(merged.merged, merged.conflicts[0]!, 'keep-both', OID_NEW);
    expect(resolved.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_1 });
    expect(resolved.objects[OID_NEW]).toEqual({ layer: 'A', blob: BLOB_2 });
  });

  it('keep-both voi delete-edit: giu phien ban con ton tai', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({});
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
    const merged = mergeSnapshots(base, ours, theirs);
    expect(merged.conflicts[0]?.kind).toBe('delete-edit');
    const resolved = resolveConflict(merged.merged, merged.conflicts[0]!, 'keep-both');
    expect(resolved.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_2 });
  });

  it('keep-both voi edit-delete: giu phien ban con ton tai (ours)', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({});
    const merged = mergeSnapshots(base, ours, theirs);
    expect(merged.conflicts[0]?.kind).toBe('edit-delete');
    const resolved = resolveConflict(merged.merged, merged.conflicts[0]!, 'keep-both');
    expect(resolved.objects[OID_1]).toEqual({ layer: 'A', blob: BLOB_1 });
  });

  it('layer-props voi keep-ours: giu thuoc tinh ours', () => {
    const baseLayers = { ...LAYERS };
    const oursLayers = { ...LAYERS, A: { name: 'A', props: { ...PROPS_A, color: 'aci:3' } } };
    const theirsLayers = { ...LAYERS, A: { name: 'A', props: { ...PROPS_A, color: 'rgb:1,2,3' } } };
    const merged = mergeSnapshots(
      { layers: baseLayers, objects: {} },
      { layers: oursLayers, objects: {} },
      { layers: theirsLayers, objects: {} },
    );
    expect(merged.conflicts[0]?.kind).toBe('layer-props');
    const resolved = resolveConflict(merged.merged, merged.conflicts[0]!, 'keep-ours');
    expect(resolved.layers.A?.props.color).toBe('aci:3');
  });

  it('layer-props voi take-theirs: lay thuoc tinh theirs', () => {
    const baseLayers = { ...LAYERS };
    const oursLayers = { ...LAYERS, A: { name: 'A', props: { ...PROPS_A, color: 'aci:3' } } };
    const theirsLayers = { ...LAYERS, A: { name: 'A', props: { ...PROPS_A, color: 'rgb:1,2,3' } } };
    const merged = mergeSnapshots(
      { layers: baseLayers, objects: {} },
      { layers: oursLayers, objects: {} },
      { layers: theirsLayers, objects: {} },
    );
    const resolved = resolveConflict(merged.merged, merged.conflicts[0]!, 'take-theirs');
    expect(resolved.layers.A?.props.color).toBe('rgb:1,2,3');
  });

  it('keep-both thi can oid moi', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
    const merged = mergeSnapshots(base, ours, theirs);
    expect(() => resolveConflict(merged.merged, merged.conflicts[0]!, 'keep-both')).toThrow(CoreError);
  });

  it('khong sua snapshot dau vao', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
    const merged = mergeSnapshots(base, ours, theirs);
    const before = JSON.stringify(merged.merged);
    resolveConflict(merged.merged, merged.conflicts[0]!, 'take-theirs');
    expect(JSON.stringify(merged.merged)).toBe(before);
  });

  it('conflict phai dung loai de giai', () => {
    const base = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_0 } });
    const ours = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_1 } });
    const theirs = snapshot({ [OID_1]: { layer: 'A', blob: BLOB_2 } });
    const conflict = firstConflict(base, ours, theirs);
    expect(conflict.kind).toBe('edit-edit');
    expect(conflict.base).toEqual({ layer: 'A', blob: BLOB_0 });
    expect(conflict.ours).toEqual({ layer: 'A', blob: BLOB_1 });
    expect(conflict.theirs).toEqual({ layer: 'A', blob: BLOB_2 });
  });
});

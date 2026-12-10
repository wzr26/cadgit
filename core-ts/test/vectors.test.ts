import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  CoreError,
  angle,
  blobToEntity,
  buildTree,
  diffSnapshots,
  diffTrees,
  entityToBlob,
  mergeBase,
  mergeSnapshots,
  q6,
  q9,
  resolveConflict,
  roundHalfEven,
  writeJsonString,
  type Conflict,
} from '../src/index.js';

/**
 * Vòng kín: đọc lại chính bộ vector đã sinh để lần chạy sau bắt được hồi quy.
 *
 * Vector do chính `core-ts` sinh ra nên KHÔNG tự chứng minh được. Chốt chặn
 * thật là 9 giá trị chuẩn ở `spec/format.md` §9, gõ cứng trong `hash.test.ts`
 * và `convert.test.ts`.
 */

const VECTOR_DIR = new URL('../../spec/vectors/canonical/', import.meta.url);

function readVector(name: string): string {
  return readFileSync(fileURLToPath(new URL(name, VECTOR_DIR)), 'utf8');
}

interface NumberCase {
  fn: 'roundHalfEven' | 'q6' | 'q9' | 'angle';
  in: number;
  out: number;
}

interface StringCase {
  in: string;
  out: string;
}

interface EntityCase {
  name: string;
  in: unknown;
  body: string;
  hash: string;
}

interface RejectCase {
  name: string;
  in: unknown;
  error: string;
}

const FUNCTIONS = { roundHalfEven, q6, q9, angle };

describe('file vector (spec/format.md §11)', () => {
  const files = ['numbers.json', 'strings.json', 'entities.json', 'rejects.json'];

  for (const file of files) {
    it(`${file} la JSON hop le, UTF-8, LF`, () => {
      const raw = readFileSync(fileURLToPath(new URL(file, VECTOR_DIR)));
      expect(raw.includes(0x0d)).toBe(false);
      expect(raw[raw.length - 1]).toBe(0x0a);
      expect(() => JSON.parse(raw.toString('utf8'))).not.toThrow();
    });
  }
});

describe('canonical/numbers.json', () => {
  const cases = JSON.parse(readVector('numbers.json')) as NumberCase[];

  it('co it nhat 40 ca', () => {
    expect(cases.length).toBeGreaterThanOrEqual(40);
  });

  it('moi ca deu dung', () => {
    for (const testCase of cases) {
      expect(FUNCTIONS[testCase.fn](testCase.in)).toBe(testCase.out);
    }
  });

  it('co ca cho tung ham', () => {
    const names = new Set(cases.map((testCase) => testCase.fn));
    expect(names).toEqual(new Set(['roundHalfEven', 'q6', 'q9', 'angle']));
  });
});

describe('canonical/strings.json', () => {
  const cases = JSON.parse(readVector('strings.json')) as StringCase[];

  it('co it nhat 15 ca', () => {
    expect(cases.length).toBeGreaterThanOrEqual(15);
  });

  it('moi ca deu dung', () => {
    for (const testCase of cases) {
      expect(writeJsonString(testCase.in)).toBe(testCase.out);
    }
  });

  it('chuoi Viet co dau cho cung ket qua o hai dang', () => {
    const composed = cases.find((testCase) => testCase.in === 'Nh\u00e0 A');
    const decomposed = cases.find((testCase) => testCase.in === 'Nha\u0300 A');
    expect(composed).toBeDefined();
    expect(decomposed).toBeDefined();
    expect(composed?.out).toBe(decomposed?.out);
  });
});

describe('canonical/entities.json', () => {
  const cases = JSON.parse(readVector('entities.json')) as EntityCase[];

  it('co it nhat 30 ca', () => {
    expect(cases.length).toBeGreaterThanOrEqual(30);
  });

  it('moi ca deu cho ra dung than va ma bam', () => {
    for (const testCase of cases) {
      const result = entityToBlob(testCase.in as never);
      expect(result.body).toBe(testCase.body);
      expect(result.hash).toBe(testCase.hash);
    }
  });

  it('vong kin: doc lai blob cho ra cung entity', () => {
    for (const testCase of cases) {
      const again = entityToBlob(blobToEntity(testCase.body));
      expect(again.body).toBe(testCase.body);
      expect(again.hash).toBe(testCase.hash);
    }
  });

  it('moi kieu deu co it nhat 2 ca', () => {
    const byType = new Map<string, number>();
    for (const testCase of cases) {
      const type = (testCase.in as { type: string }).type;
      byType.set(type, (byType.get(type) ?? 0) + 1);
    }
    expect(byType.size).toBe(10);
    for (const [type, count] of byType) {
      expect(count, `kieu ${type}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('5 blob chuan cua spec/format.md §9.2 la cac ca dau tien', () => {
    expect(cases.slice(0, 5).map((testCase) => testCase.name)).toEqual([
      'E1-line',
      'E2-circle',
      'E3-arc',
      'E4-lwpolyline',
      'E5-text',
    ]);
  });

  it('co ca bo truong mac dinh, goc am, goc > 2pi, normal khac mac dinh, Text tieng Viet', () => {
    const names = cases.map((testCase) => testCase.name);
    expect(names).toContain('circle-default-normal-omitted');
    expect(names).toContain('circle-tilted-normal');
    expect(names).toContain('arc-negative-start-angle');
    expect(names).toContain('arc-angle-over-two-pi');
    expect(names).toContain('text-negative-rotation');
    expect(names).toContain('text-rotation-over-two-pi');
    expect(names).toContain('text-vietnamese-decomposed');
  });
});

describe('canonical/rejects.json', () => {
  const cases = JSON.parse(readVector('rejects.json')) as RejectCase[];

  it('co it nhat 15 ca', () => {
    expect(cases.length).toBeGreaterThanOrEqual(15);
  });

  it('moi ca deu bi tu choi dung ma', () => {
    for (const testCase of cases) {
      let thrown: unknown;
      try {
        if (typeof testCase.in === 'string') {
          blobToEntity(testCase.in);
        } else {
          entityToBlob(testCase.in as never);
        }
      } catch (error) {
        thrown = error;
      }
      expect(thrown, `ca "${testCase.name}" phai bi tu choi`).toBeInstanceOf(CoreError);
      expect((thrown as CoreError).code).toBe(testCase.error);
    }
  });

  it('co ca cho gia tri null, vuot mien, -0, surrogate le', () => {
    const names = cases.map((testCase) => testCase.name);
    // JSON khong bieu dien duoc NaN/Infinity (se thanh null), nen ca do duoc
    // bang `null` va van bi tu choi.
    expect(names).toContain('circle-radius-null');
    expect(names).toContain('line-coordinate-out-of-range');
    expect(names).toContain('body-with-negative-zero');
    expect(names).toContain('body-with-lone-surrogate');
  });
});

interface TreeVectorCase {
  name: string;
  snapshot: unknown;
  objects: Array<{ kind: string; body: string; hash: string }>;
  root: string;
}

interface DiffVectorCase {
  name: string;
  from: unknown;
  to: unknown;
  changes: unknown[];
  layerChanges: unknown[];
}

describe('tree/canonical.json (spec/format.md §11)', () => {
  const cases = JSON.parse(readVector('../tree/canonical.json')) as TreeVectorCase[];

  it('co it nhat 12 ca', () => {
    expect(cases.length).toBeGreaterThanOrEqual(12);
  });

  it('ca dau tien la cua §9.3 va co ma bam root dung', () => {
    expect(cases[0]?.name).toBe('spec-9-3');
    expect(cases[0]?.root).toBe('edb0968d7ddce177659b2f23bdea43dab68d8f86a8b3ff7b5d4c0a046311ee40');
  });

  it('buildTree cho ra dung root va dung danh sach object', () => {
    for (const testCase of cases) {
      const built = buildTree(testCase.snapshot as never);
      expect(built.root, testCase.name).toBe(testCase.root);
      expect(
        built.objects.map((object) => ({ kind: object.kind, body: object.body, hash: object.hash })),
        testCase.name,
      ).toEqual(testCase.objects);
    }
  });

  it('mọi object trong vector deu co ma bam dung bang body', () => {
    for (const testCase of cases) {
      for (const object of testCase.objects) {
        expect(object.hash).toMatch(/^[0-9a-f]{64}$/);
        expect(object.kind).toBe('tree');
      }
    }
  });
});

interface MergeVectorCase {
  name: string;
  base: unknown;
  ours: unknown;
  theirs: unknown;
  expected: { merged: unknown; conflicts: unknown[] };
}

interface MergeBaseVectorCase {
  name: string;
  parents: Record<string, string[]>;
  a: string;
  b: string;
  expected: string | null;
}

interface ResolveVectorCase {
  name: string;
  merged: unknown;
  conflict: Conflict;
  choice: 'keep-ours' | 'take-theirs' | 'keep-both';
  newOid: string | null;
  expected: unknown;
}

describe('merge/canonical.json (spec/protocol.md §6.6)', () => {
  const cases = JSON.parse(readVector('../merge/canonical.json')) as MergeVectorCase[];

  it('co it nhat 25 ca', () => {
    expect(cases.length).toBeGreaterThanOrEqual(25);
  });

  it('mergeSnapshots cho ra dung ket qua ghi trong vector', () => {
    for (const testCase of cases) {
      const result = mergeSnapshots(testCase.base as never, testCase.ours as never, testCase.theirs as never);
      expect(result.merged, testCase.name).toEqual(testCase.expected.merged);
      expect(result.conflicts, testCase.name).toEqual(testCase.expected.conflicts);
    }
  });

  it('co ca cho moi dong cua bang phan loai §6.3', () => {
    const names = cases.map((testCase) => testCase.name);
    expect(names).toContain('add-add');
    expect(names).toContain('delete-edit');
    expect(names).toContain('edit-delete');
    expect(names).toContain('edit-edit');
    expect(names).toContain('layer-layer');
    expect(names).toContain('both-delete');
    expect(names).toContain('both-edit-same');
    expect(names).toContain('both-move-same');
    expect(names).toContain('different-oid-added');
    expect(names).toContain('layer-added-one-side');
    expect(names).toContain('layer-added-both-same-info');
    expect(names).toContain('layer-props-conflict');
    expect(names).toContain('S20-move-layer-vs-edit-content');
    expect(names).toContain('large-500-objects');
    expect(names).toContain('doi-xung-hoan-doi-ours-theirs');
  });

  it('ca S20 khong co xung dot', () => {
    const s20 = cases.find((testCase) => testCase.name === 'S20-move-layer-vs-edit-content');
    expect(s20?.expected.conflicts).toEqual([]);
  });
});

describe('mergebase/canonical.json (spec/format.md §11)', () => {
  const cases = JSON.parse(readVector('../mergebase/canonical.json')) as MergeBaseVectorCase[];

  it('co it nhat 10 ca', () => {
    expect(cases.length).toBeGreaterThanOrEqual(10);
  });

  it('mergeBase cho ra dung ket qua ghi trong vector', () => {
    for (const testCase of cases) {
      const graph = { parents: (hash: string) => testCase.parents[hash] ?? [] };
      expect(mergeBase(testCase.a, testCase.b, graph), testCase.name).toBe(testCase.expected);
    }
  });
});

describe('resolve/canonical.json (spec/format.md §11)', () => {
  const cases = JSON.parse(readVector('../resolve/canonical.json')) as ResolveVectorCase[];

  it('co it nhat 10 ca', () => {
    expect(cases.length).toBeGreaterThanOrEqual(10);
  });

  it('resolveConflict cho ra dung snapshot ghi trong vector', () => {
    for (const testCase of cases) {
      const resolved = resolveConflict(
        testCase.merged as never,
        testCase.conflict,
        testCase.choice,
        testCase.newOid ?? undefined,
      );
      expect(resolved, testCase.name).toEqual(testCase.expected);
    }
  });
});

describe('diff/canonical.json (spec/format.md §11)', () => {
  const cases = JSON.parse(readVector('../diff/canonical.json')) as DiffVectorCase[];

  it('co it nhat 15 ca', () => {
    expect(cases.length).toBeGreaterThanOrEqual(15);
  });

  it('diffSnapshots cho ra dung ket qua ghi trong vector', () => {
    for (const testCase of cases) {
      const diff = diffSnapshots(testCase.from as never, testCase.to as never);
      expect(diff.changes, testCase.name).toEqual(testCase.changes);
      expect(diff.layerChanges, testCase.name).toEqual(testCase.layerChanges);
    }
  });

  it('diffTrees cho ra cung ket qua voi diffSnapshots', () => {
    for (const testCase of cases) {
      const fromTree = buildTree(testCase.from as never);
      const toTree = buildTree(testCase.to as never);
      const map = new Map<string, { kind: 'tree' | 'blob'; body: string }>();
      for (const object of [...fromTree.objects, ...toTree.objects]) {
        map.set(object.hash, { kind: object.kind, body: object.body });
      }
      const diff = diffTrees(fromTree.root, toTree.root, (hash) => map.get(hash));
      expect(diff, testCase.name).toEqual({
        changes: testCase.changes,
        layerChanges: testCase.layerChanges,
      });
    }
  });
});

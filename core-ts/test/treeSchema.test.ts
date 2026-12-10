import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  CoreError,
  canonicalize,
  flatten,
  hashObject,
  parseBucketBody,
  parseCommitBody,
  parseLayerBody,
  parseRootBody,
  validateTree,
  type LoadedObject,
  type ObjectLoader,
} from '../src/index.js';

const VECTOR_FILE = fileURLToPath(
  new URL('../../spec/vectors/tree/rejects.json', import.meta.url),
);

interface RejectVectorCase {
  readonly name: string;
  readonly objects: ReadonlyArray<{ kind: 'blob' | 'tree' | 'commit'; body: string; hash: string }>;
  readonly root: string;
  readonly error: { code: string; reason: string };
}

function loaderOf(objects: ReadonlyArray<{ kind: 'blob' | 'tree' | 'commit'; body: string; hash: string }>): {
  load: ObjectLoader;
  map: Map<string, LoadedObject>;
} {
  const map = new Map<string, LoadedObject>();
  for (const object of objects) {
    map.set(object.hash, { kind: object.kind, body: object.body });
  }
  const load: ObjectLoader = (hash) => map.get(hash);
  return { load, map };
}

function reasonOf(error: unknown): string | undefined {
  if (!(error instanceof CoreError)) return undefined;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason : undefined;
}

describe('vector tree/rejects.json', () => {
  const cases = JSON.parse(readFileSync(VECTOR_FILE, 'utf8')) as RejectVectorCase[];

  it('co it nhat 25 ca', () => {
    expect(cases.length).toBeGreaterThanOrEqual(25);
  });

  it('moi ca deu bi tu choi dung ma va dung ly do', () => {
    for (const testCase of cases) {
      const { load, map } = loaderOf(testCase.objects);
      const root = map.get(testCase.root);

      let thrown: unknown;
      try {
        if (root?.kind === 'commit') {
          parseCommitBody(root.body);
        } else {
          try {
            flatten(testCase.root, load);
          } catch (error) {
            thrown = error;
            if (thrown === undefined) {
              // `flatten` khong bat loi: thu `validateTree` (bat bien day du hon).
              validateTree(testCase.root, load);
            }
          }
        }
      } catch (error) {
        thrown = error;
      }

      expect(thrown, `ca "${testCase.name}" phai bi tu choi`).toBeInstanceOf(CoreError);
      const error = thrown as CoreError;
      expect(error.code, `ca "${testCase.name}": ma loi`).toBe(testCase.error.code);
      expect(reasonOf(error), `ca "${testCase.name}": ly do`).toBe(testCase.error.reason);
    }
  });

  it('co du ca cho tung tinh huong bat buoc', () => {
    const names = cases.map((testCase) => testCase.name);
    for (const required of [
      'oid-o-hai-layer',
      'bucket-sai-tien-to',
      'bucket-khong-sap-xep',
      'bucket-trung-oid',
      'bucket-rong',
      'layer-buckets-khong-sap-xep',
      'root-layers-khong-sap-xep',
      'key-lech-ten-layer',
      'props-color-sai',
      'tham-chieu-sai-loai',
      'khoa-la-o-bucket',
      'khoa-la-o-layer',
      'khoa-la-o-root',
      'oid-khong-phai-uuid-v4',
      'hash-khong-phai-64-hex',
      'commit-time-rac',
      'commit-ba-cha',
      'commit-cha-trung',
      'commit-message-toan-khoang-trang',
      'commit-author-id-am',
      'commit-thieu-author-name',
    ]) {
      expect(names, `thieu ca "${required}"`).toContain(required);
    }
  });

  it('co it nhat 4 ca ten layer chua ky tu cam', () => {
    const names = cases.map((testCase) => testCase.name);
    const forbidden = names.filter((name) => name.startsWith('ten-layer-ky-tu-cap-'));
    expect(forbidden.length).toBeGreaterThanOrEqual(4);
  });
});

describe('parseBucketBody (spec/format.md §7.1)', () => {
  const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
  const OID_2 = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
  const HASH = 'a'.repeat(64);

  it('nhan bucket hop le', () => {
    const body = canonicalize({ objects: [[OID_1, HASH]], t: 'bucket', v: 1 });
    const parsed = parseBucketBody(body);
    expect(parsed.objects).toHaveLength(1);
    expect(parsed.t).toBe('bucket');
  });

  it('tu choi bucket rong', () => {
    const body = canonicalize({ objects: [], t: 'bucket', v: 1 });
    expect(() => parseBucketBody(body)).toThrow(CoreError);
  });

  it('tu choi oid khong phai UUID v4', () => {
    const body = canonicalize({ objects: [['x', HASH]], t: 'bucket', v: 1 });
    expect(() => parseBucketBody(body)).toThrow(CoreError);
  });

  it('tu choi hash khong phai 64 hex thuong', () => {
    const body = canonicalize({ objects: [[OID_1, 'AB']], t: 'bucket', v: 1 });
    expect(() => parseBucketBody(body)).toThrow(CoreError);
  });

  it('tu choi danh sach khong sap xep', () => {
    const body = canonicalize({
      objects: [
        [OID_2, HASH],
        [OID_1, HASH],
      ],
      t: 'bucket',
      v: 1,
    });
    expect(() => parseBucketBody(body)).toThrow(CoreError);
  });

  it('tu choi oid trung', () => {
    const body = canonicalize({
      objects: [
        [OID_1, HASH],
        [OID_1, HASH],
      ],
      t: 'bucket',
      v: 1,
    });
    expect(() => parseBucketBody(body)).toThrow(CoreError);
  });

  it('tu choi khoa la', () => {
    const body = canonicalize({ objects: [[OID_1, HASH]], t: 'bucket', v: 1, extra: 1 });
    expect(() => parseBucketBody(body)).toThrow(CoreError);
  });

  it('tu choi than khong chuan hoa', () => {
    const body = `${canonicalize({ objects: [[OID_1, HASH]], t: 'bucket', v: 1 })} `;
    expect(() => parseBucketBody(body)).toThrow(CoreError);
  });
});

describe('parseLayerBody (spec/format.md §7.2)', () => {
  const HASH = 'a'.repeat(64);
  const PROPS = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };

  it('nhan layer hop le', () => {
    const body = canonicalize({ buckets: [['3f', HASH]], name: 'Nha', props: PROPS, t: 'layer', v: 1 });
    expect(parseLayerBody(body).name).toBe('Nha');
  });

  it('nhan ten co dau tieng Viet', () => {
    const body = canonicalize({
      buckets: [['3f', HASH]],
      name: 'Nhà',
      props: PROPS,
      t: 'layer',
      v: 1,
    });
    expect(parseLayerBody(body).name).toBe('Nhà');
  });

  it('tu choi ten chua ky tu cam', () => {
    for (const ch of ['<', '>', '/', '\\', '"', ':', ';', '?', '*', '|', ',', '=']) {
      const body = canonicalize({
        buckets: [['3f', HASH]],
        name: `A${ch}B`,
        props: PROPS,
        t: 'layer',
        v: 1,
      });
      expect(() => parseLayerBody(body), `ky tu "${ch}"`).toThrow(CoreError);
    }
  });

  it('tu choi ten rong', () => {
    const body = canonicalize({ buckets: [['3f', HASH]], name: '', props: PROPS, t: 'layer', v: 1 });
    expect(() => parseLayerBody(body)).toThrow(CoreError);
  });

  it('tu choi props sai', () => {
    const body = canonicalize({
      buckets: [['3f', HASH]],
      name: 'A',
      props: { ...PROPS, color: 'purple' },
      t: 'layer',
      v: 1,
    });
    expect(() => parseLayerBody(body)).toThrow(CoreError);
  });

  it('tu choi buckets khong sap xep', () => {
    const body = canonicalize({
      buckets: [
        ['cf', HASH],
        ['3f', HASH],
      ],
      name: 'A',
      props: PROPS,
      t: 'layer',
      v: 1,
    });
    expect(() => parseLayerBody(body)).toThrow(CoreError);
  });
});

describe('parseRootBody (spec/format.md §7.3)', () => {
  const HASH = 'a'.repeat(64);

  it('nhan root hop le', () => {
    const body = canonicalize({ layers: [['A', HASH]], t: 'root', v: 1 });
    expect(parseRootBody(body).layers).toHaveLength(1);
  });

  it('tu choi layers khong sap xep', () => {
    const body = canonicalize({
      layers: [
        ['B', HASH],
        ['A', HASH],
      ],
      t: 'root',
      v: 1,
    });
    expect(() => parseRootBody(body)).toThrow(CoreError);
  });

  it('tu choi layers trung KEY', () => {
    const body = canonicalize({
      layers: [
        ['A', HASH],
        ['A', HASH],
      ],
      t: 'root',
      v: 1,
    });
    expect(() => parseRootBody(body)).toThrow(CoreError);
  });
});

describe('parseCommitBody (spec/format.md §8)', () => {
  const GOOD = {
    author: { id: 12, name: 'Thăm dò' },
    message: 'Hiện trạng 01/2020',
    parents: [],
    time: '2026-10-16T09:00:00Z',
    tree: 'a'.repeat(64),
    v: 1,
  };

  it('nhan commit hop le', () => {
    const parsed = parseCommitBody(canonicalize(GOOD));
    expect(parsed.author.id).toBe(12);
    expect(parsed.parents).toEqual([]);
  });

  it('tu choi 3 cha', () => {
    const body = canonicalize({
      ...GOOD,
      parents: ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)],
    });
    expect(() => parseCommitBody(body)).toThrow(CoreError);
  });

  it('tu choi cha trung', () => {
    const body = canonicalize({ ...GOOD, parents: ['a'.repeat(64), 'a'.repeat(64)] });
    expect(() => parseCommitBody(body)).toThrow(CoreError);
  });

  it('tu choi time rac', () => {
    expect(() => parseCommitBody(canonicalize({ ...GOOD, time: 'khong-phai' }))).toThrow(CoreError);
    expect(() => parseCommitBody(canonicalize({ ...GOOD, time: '2026-02-30T09:00:00Z' }))).toThrow(
      CoreError,
    );
  });

  it('tu choi message rong hoac toan khoang trang', () => {
    expect(() => parseCommitBody(canonicalize({ ...GOOD, message: '' }))).toThrow(CoreError);
    expect(() => parseCommitBody(canonicalize({ ...GOOD, message: '   ' }))).toThrow(CoreError);
  });

  it('tu choi author.id khong phai so nguyen duong', () => {
    expect(() => parseCommitBody(canonicalize({ ...GOOD, author: { id: 0, name: 'X' } }))).toThrow(
      CoreError,
    );
    expect(() => parseCommitBody(canonicalize({ ...GOOD, author: { id: -3, name: 'X' } }))).toThrow(
      CoreError,
    );
  });

  it('tu choi thieu author.name', () => {
    expect(() => parseCommitBody(canonicalize({ ...GOOD, author: { id: 12 } }))).toThrow(CoreError);
  });

  it('tu choi khoa la', () => {
    expect(() => parseCommitBody(canonicalize({ ...GOOD, extra: 1 }))).toThrow(CoreError);
  });

  it('mã băm cua commit dung cong thuc', () => {
    const body = canonicalize(GOOD);
    expect(hashObject('commit', body)).toMatch(/^[0-9a-f]{64}$/);
  });
});

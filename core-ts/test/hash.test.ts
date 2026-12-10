import { describe, expect, it } from 'vitest';

import { canonicalize, hashObject } from '../src/index.js';

/**
 * 9 giá trị chuẩn ở `spec/format.md` §9.2–§9.3.
 *
 * Chúng được tính bằng một bản cài đặt độc lập nhỏ của PM, nên đây là chốt
 * chặn thật cho `core-ts`. Thân body và mã băm đều GÕ CỨNG ở đây.
 */

const OID = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const E1_HASH = 'ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51';
const BUCKET_HASH = 'd99a462d3a5fa7a2878218b4d2f30ad909195f604a0dcab6e601032a5a06abe2';
const LAYER_HASH = '3ba967e21bef9a3af2bc768761ddd34caefdb500d5fadeee60530f7a7afd85aa';
const ROOT_HASH = 'edb0968d7ddce177659b2f23bdea43dab68d8f86a8b3ff7b5d4c0a046311ee40';
const COMMIT_HASH = 'fc7b5d6811e36a6b6a4bbd079e429c577e059208206cb05ec25c2a6d7b1e680c';

describe('9 gia tri chuan (spec/format.md §9.3)', () => {
  it('bucket', () => {
    const body = canonicalize({
      objects: [[OID, E1_HASH]],
      t: 'bucket',
      v: 1,
    });
    expect(body).toBe(
      '{"objects":[["3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f","ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51"]],"t":"bucket","v":1}',
    );
    expect(hashObject('tree', body)).toBe(BUCKET_HASH);
  });

  it('layer', () => {
    const body = canonicalize({
      buckets: [['3f', BUCKET_HASH]],
      name: 'Nha',
      props: { color: 'aci:3', linetype: 'continuous', lineweight: 'default' },
      t: 'layer',
      v: 1,
    });
    expect(body).toBe(
      '{"buckets":[["3f","d99a462d3a5fa7a2878218b4d2f30ad909195f604a0dcab6e601032a5a06abe2"]],"name":"Nha","props":{"color":"aci:3","linetype":"continuous","lineweight":"default"},"t":"layer","v":1}',
    );
    expect(hashObject('tree', body)).toBe(LAYER_HASH);
  });

  it('root', () => {
    const body = canonicalize({
      layers: [['NHA', LAYER_HASH]],
      t: 'root',
      v: 1,
    });
    expect(body).toBe(
      '{"layers":[["NHA","3ba967e21bef9a3af2bc768761ddd34caefdb500d5fadeee60530f7a7afd85aa"]],"t":"root","v":1}',
    );
    expect(hashObject('tree', body)).toBe(ROOT_HASH);
  });

  it('commit', () => {
    const body = canonicalize({
      author: { id: 12, name: 'Th\u0103m d\u00F2' },
      message: 'Hi\u1EC7n tr\u1EA1ng 01/2020',
      parents: [],
      time: '2026-10-16T09:00:00Z',
      tree: ROOT_HASH,
      v: 1,
    });
    expect(body).toBe(
      '{"author":{"id":12,"name":"Th\u0103m d\u00F2"},"message":"Hi\u1EC7n tr\u1EA1ng 01/2020","parents":[],"time":"2026-10-16T09:00:00Z","tree":"edb0968d7ddce177659b2f23bdea43dab68d8f86a8b3ff7b5d4c0a046311ee40","v":1}',
    );
    expect(hashObject('commit', body)).toBe(COMMIT_HASH);
  });
});

describe('hashObject (spec/format.md §5)', () => {
  it('ma bam 64 ky tu hex thuong', () => {
    const hash = hashObject('blob', '{}');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('tiền tố theo loại object', () => {
    // Cùng thân, khác loại -> khác mã băm.
    expect(hashObject('blob', '{"a":1}')).not.toBe(hashObject('tree', '{"a":1}'));
    expect(hashObject('tree', '{"a":1}')).not.toBe(hashObject('commit', '{"a":1}'));
  });

  it('khac mot byte thi khac ma bam', () => {
    expect(hashObject('blob', '{"a":1}')).not.toBe(hashObject('blob', '{"a":2}'));
  });
});

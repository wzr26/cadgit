import {describe, expect, it} from 'vitest';

import {FIT_MAX_ZOOM, MIN_FIT_SPAN, fitTargetOf} from './modelProjection';

describe('fitTargetOf (P7-02a)', () => {
  it('khung một điểm (kích thước 0) được nới tới MIN_FIT_SPAN và luôn có maxZoom', () => {
    const target = fitTargetOf({minX: 10, minY: 20, maxX: 10, maxY: 20});
    const [minX, minY, maxX, maxY] = target.extent;
    expect(maxX - minX).toBeCloseTo(MIN_FIT_SPAN);
    expect(maxY - minY).toBeCloseTo(MIN_FIT_SPAN);
    expect((minX + maxX) / 2).toBeCloseTo(10);
    expect((minY + maxY) / 2).toBeCloseTo(20);
    expect(target.maxZoom).toBe(FIT_MAX_ZOOM);
  });

  it('khung chỉ thẳng đứng vẫn có chiều rộng tối thiểu', () => {
    const target = fitTargetOf({minX: 0, minY: 0, maxX: 0, maxY: 50});
    const [minX, , maxX] = target.extent;
    expect(maxX - minX).toBeCloseTo(MIN_FIT_SPAN);
  });

  it('khung đủ lớn giữ nguyên, không bị nới', () => {
    const target = fitTargetOf({minX: -100, minY: 5, maxX: 300, maxY: 85});
    expect(target.extent).toEqual([-100, 5, 300, 85]);
    expect(target.maxZoom).toBe(FIT_MAX_ZOOM);
  });
});

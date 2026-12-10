import {cleanup} from '@testing-library/react';
import {afterEach, beforeAll, vi} from 'vitest';

import '@testing-library/jest-dom/vitest';

// Vitest chạy không globals nên Testing Library không tự dọn DOM sau mỗi
// test: dọn tay để các test trong một file không nhìn thấy nhau.
afterEach(() => {
  cleanup();
});

// jsdom không có window.matchMedia (Primer dùng cho overlay/menu):
// giả lập tối thiểu, mặc định sáng.
beforeAll(() => {
  if (typeof window.matchMedia !== 'function') {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  }
  // jsdom cũng không có ResizeObserver (Primer Dialog/Overlay cần).
  if (typeof window.ResizeObserver !== 'function') {
    class StubObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    Object.defineProperty(window, 'ResizeObserver', {writable: true, value: StubObserver});
    Object.defineProperty(globalThis, 'ResizeObserver', {writable: true, value: StubObserver});
  }
});

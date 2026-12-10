import {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import {BaseStyles, ThemeProvider} from '@primer/react';

type Mode = 'auto' | 'day' | 'night';

const STORAGE_KEY = 'cadgit-color-mode';

function initialMode(): Mode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'day' || saved === 'night' || saved === 'auto') return saved;
  } catch {
    // localStorage không dùng được: dùng theo hệ thống.
  }
  return 'auto';
}

function useSystemDark(): boolean {
  const [dark, setDark] = useState(() =>
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setDark(event.matches);
    };
    query.addEventListener('change', onChange);
    return () => {
      query.removeEventListener('change', onChange);
    };
  }, []);
  return dark;
}

interface ColorModeState {
  mode: Mode;
  setMode: (mode: Mode) => void;
  /** Đã quyết theo hệ thống (dùng cho màu hiển thị, ví dụ bản đồ). */
  dark: boolean;
}

const ColorModeContext = createContext<ColorModeState | null>(null);

/**
 * Chủ đề sáng/tối (P6-01): mặc định `auto` theo hệ thống
 * (`prefers-color-scheme`, theo dõi thay đổi), nút đổi xoay vòng
 * theo hệ thống → sáng → tối, lưu vào localStorage.
 *
 * Primer v37 giữ nguyên `data-color-mode="auto"` nên CSS theo `auto` luôn
 * rơi vào light: vì vậy tự quyết `day`/`night` rồi mới truyền vào
 * ThemeProvider. Màu sắc lấy từ theme Primer, không mã màu thô
 * (DESIGN_SYSTEM.md §3.2).
 */
export function ColorModeProvider({children}: {children: ReactNode}) {
  const [mode, setModeState] = useState<Mode>(initialMode);
  const systemDark = useSystemDark();

  const setMode = useCallback((next: Mode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Bỏ qua khi không ghi được.
    }
  }, []);

  const resolved = mode === 'auto' ? (systemDark ? 'night' : 'day') : mode;
  const value = useMemo(
    () => ({mode, setMode, dark: resolved === 'night'}),
    [mode, setMode, resolved],
  );

  return (
    <ColorModeContext.Provider value={value}>
      <ThemeProvider colorMode={resolved} dayScheme="light" nightScheme="dark">
        <BaseStyles>{children}</BaseStyles>
      </ThemeProvider>
    </ColorModeContext.Provider>
  );
}

export function useColorMode(): ColorModeState {
  const state = useContext(ColorModeContext);
  if (state === null) throw new Error('useColorMode phải nằm trong ColorModeProvider.');
  return state;
}

/** Chu kỳ nút đổi: auto → day → night → auto. */
export function nextMode(mode: Mode): Mode {
  if (mode === 'auto') return 'day';
  if (mode === 'day') return 'night';
  return 'auto';
}

export function modeLabel(mode: Mode): string {
  if (mode === 'auto') return 'theo hệ thống';
  return mode === 'night' ? 'tối' : 'sáng';
}

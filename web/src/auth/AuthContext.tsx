import {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import {useQueryClient} from '@tanstack/react-query';

import {onUnauthorized, type Me} from '../api/client';
import {queryKeys, useLogin, useLogout, useMe} from '../api/queries';

interface AuthState {
  me: Me | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<Me>;
  logout: () => Promise<void>;
  /** Sau signup/OAuth (đăng nhập ngoài `login()`): xóa cờ signedOut, tải lại `/me`. */
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({children}: {children: ReactNode}) {
  const meQuery = useMe();
  const loginMutation = useLogin();
  const logoutMutation = useLogout();
  const queryClient = useQueryClient();
  const [signedOut, setSignedOut] = useState(false);

  // 401 giữa chừng (phiên hết hạn ở tab khác): về trạng thái chưa đăng nhập.
  useEffect(() => {
    onUnauthorized(() => {
      setSignedOut(true);
    });
    return () => {
      onUnauthorized(null);
    };
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      setSignedOut(false);
      return loginMutation.mutateAsync({username, password});
    },
    [loginMutation],
  );

  const logout = useCallback(async () => {
    try {
      await logoutMutation.mutateAsync();
    } finally {
      setSignedOut(true);
    }
  }, [logoutMutation]);

  const refresh = useCallback(async () => {
    setSignedOut(false);
    await queryClient.invalidateQueries({queryKey: queryKeys.me});
  }, [queryClient]);

  const value = useMemo<AuthState>(
    () => ({
      me: signedOut ? null : (meQuery.data ?? null),
      loading: meQuery.isLoading,
      login,
      logout,
      refresh,
    }),
    [login, logout, refresh, meQuery.data, meQuery.isLoading, signedOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const state = useContext(AuthContext);
  if (state === null) throw new Error('useAuth phải nằm trong AuthProvider.');
  return state;
}

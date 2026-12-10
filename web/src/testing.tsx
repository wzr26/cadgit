import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {render} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {ReactElement} from 'react';
import {MemoryRouter, Route, Routes} from 'react-router-dom';

import {AuthProvider} from './auth/AuthContext';
import {ColorModeProvider} from './theme/ColorMode';

/** user-event đã setup sẵn cho test. */
export const user = userEvent.setup();

export function testQueryClient() {
  return new QueryClient({
    defaultOptions: {queries: {retry: false, staleTime: Infinity}, mutations: {retry: false}},
  });
}

export interface MockRoute {
  method?: string;
  match: (url: string) => boolean;
  status: number;
  body: unknown;
}

/** Giả fetch theo URL (test đơn vị; luồng thật với server kiểm tra tay). */
export function mockFetch(routes: MockRoute[]) {
  const calls: string[] = [];
  global.fetch = (async (input: unknown, init?: {method?: string}) => {
    const url = typeof input === 'string' ? input : String(input);
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    const route = routes.find(r => (r.method ?? 'GET') === (init?.method ?? 'GET') && r.match(url));
    const status = route?.status ?? 500;
    const body = route?.body ?? {error: {code: 'unknown_error', message: 'Chưa giả lập.'}};
    // 204/205/304 không được có body (Response sẽ ném lỗi).
    if (status === 204 || status === 205 || status === 304) {
      return new Response(null, {status});
    }
    return new Response(JSON.stringify(body), {
      status,
      headers: {'Content-Type': 'application/json'},
    });
  }) as typeof fetch;
  return calls;
}

export function renderWithProviders(element: ReactElement, path = '/') {
  return render(
    <QueryClientProvider client={testQueryClient()}>
      <ColorModeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="*" element={element} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </ColorModeProvider>
    </QueryClientProvider>,
  );
}

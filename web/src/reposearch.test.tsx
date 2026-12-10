import {render, screen, waitFor} from '@testing-library/react';
import {MemoryRouter, Route, Routes, useLocation} from 'react-router-dom';
import {QueryClientProvider} from '@tanstack/react-query';
import {BaseStyles, ThemeProvider} from '@primer/react';
import {describe, expect, it} from 'vitest';

import {RepoSearchBox} from './components/AppHeader';
import {mockFetch, testQueryClient, user} from './testing';

const REPOS = [
  {id: 1, owner: {login: 'mo-than-a', kind: 'org'}, name: 'hien-trang', visibility: 'private'},
  {id: 2, owner: {login: 'mo-than-a', kind: 'org'}, name: 'quy-hoach', visibility: 'public'},
];

function renderSearch() {
  return render(
    <QueryClientProvider client={testQueryClient()}>
      <ThemeProvider colorMode="day" dayScheme="light" nightScheme="dark">
        <BaseStyles>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route path="*" element={<RepoSearchBox autoId="q" />} />
            </Routes>
          </MemoryRouter>
        </BaseStyles>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

function renderSearchWithLocation() {
  return render(
    <QueryClientProvider client={testQueryClient()}>
      <ThemeProvider colorMode="day" dayScheme="light" nightScheme="dark">
        <BaseStyles>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route
                path="*"
                element={
                  <>
                    <RepoSearchBox autoId="q" />
                    <LocationProbe />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </BaseStyles>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="path">{location.pathname}</div>;
}

describe('o Di toi repo (header kieu GitHub)', () => {
  it('go loc qua GET /repos?q=, Enter thi toi repo dau tien', async () => {
    const calls = mockFetch([
      {
        match: url => url.includes('/api/v1/repos?q='),
        status: 200,
        body: REPOS,
      },
    ]);
    renderSearchWithLocation();

    const input = screen.getByRole('textbox', {name: 'Đi tới kho bản vẽ'});
    await user.click(input);
    await user.type(input, 'hien');
    expect(await screen.findByText('mo-than-a/hien-trang')).toBeInTheDocument();
    expect(screen.getByText('mo-than-a/quy-hoach')).toBeInTheDocument();
    expect(calls.some(call => call.includes('/api/v1/repos?q=hien'))).toBe(true);

    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(screen.getByTestId('path').textContent).toBe('/mo-than-a/hien-trang');
    });
  });

  it('khong khop thi hien trang thai rong dung chu', async () => {
    mockFetch([
      {
        match: url => url.includes('/api/v1/repos?q='),
        status: 200,
        body: [],
      },
    ]);
    renderSearch();

    const input = screen.getByRole('textbox', {name: 'Đi tới kho bản vẽ'});
    await user.click(input);
    await user.type(input, 'khong-co');
    expect(await screen.findByText(/Không tìm thấy kho bản vẽ nào khớp/)).toBeInTheDocument();
  });

  it('phim / focus vao o tim', async () => {
    mockFetch([]);
    renderSearch();

    const input = screen.getByRole('textbox', {name: 'Đi tới kho bản vẽ'});
    expect(document.activeElement).not.toBe(input);
    await user.keyboard('/');
    expect(document.activeElement).toBe(input);
  });
});

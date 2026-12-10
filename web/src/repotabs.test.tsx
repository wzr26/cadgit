import {render, screen} from '@testing-library/react';
import {GitBranchIcon} from '@primer/octicons-react';
import {MemoryRouter} from 'react-router-dom';
import {BaseStyles, ThemeProvider} from '@primer/react';
import {describe, expect, it} from 'vitest';

import {RepoTabs} from './components/RepoTabs';

function renderTabs() {
  return render(
    <ThemeProvider colorMode="day" dayScheme="light" nightScheme="dark">
      <BaseStyles>
        <MemoryRouter>
          <RepoTabs
            tabs={[{id: 'drawing', label: 'Bản vẽ', to: '/mo-than-a/hien-trang', current: true}]}
          />
        </MemoryRouter>
      </BaseStyles>
    </ThemeProvider>,
  );
}

describe('RepoTabs (quy tac: chi tab co trang that)', () => {
  it('chi hien tab duoc truyen, khong co chu "sap co"', () => {
    const {container} = renderTabs();
    expect(screen.getByRole('link', {name: 'Bản vẽ'})).toHaveAttribute(
      'href',
      '/mo-than-a/hien-trang',
    );
    expect(container.textContent ?? '').not.toContain('sắp có');
  });

  it('tab hien tai co aria-current', () => {
    renderTabs();
    expect(screen.getByRole('link', {name: 'Bản vẽ', current: 'page'})).toBeInTheDocument();
  });

  it('so dem that moi hien, khong co so thi khong hien 0 gia', () => {
    render(
      <ThemeProvider colorMode="day" dayScheme="light" nightScheme="dark">
        <BaseStyles>
          <MemoryRouter>
            <RepoTabs
              tabs={[
                {id: 'branches', label: 'Branches', icon: GitBranchIcon, to: '/o/r/branches', count: 3},
                {id: 'commits', label: 'Commits', to: '/o/r/commits/main'},
              ]}
            />
          </MemoryRouter>
        </BaseStyles>
      </ThemeProvider>,
    );
    expect(screen.getByRole('link', {name: 'Branches (3)'})).toBeInTheDocument();
    expect(screen.getByRole('link', {name: 'Commits'})).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });
});

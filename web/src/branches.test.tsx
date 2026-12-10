import {screen, within} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import {AheadBehindBars} from './pages/BranchesPage';
import {renderWithProviders} from './testing';

describe('thanh Sau/Truoc hai phia (P6-13)', () => {
  it('hien so ca hai phia ke ca khi mot phia bang 0', () => {
    renderWithProviders(<AheadBehindBars ahead={4} behind={0} />);
    const bar = screen.getByRole('img', {name: 'Đi sau 0 commit, đi trước 4 commit'});
    expect(within(bar).getByText('sau')).toBeInTheDocument();
    expect(within(bar).getByText('trước')).toBeInTheDocument();
    expect(within(bar).getByText('0')).toBeInTheDocument();
    expect(within(bar).getByText('4')).toBeInTheDocument();
  });

  it('co ca hai so khi nhánh lech ca hai phia', () => {
    renderWithProviders(<AheadBehindBars ahead={2} behind={7} />);
    const bar = screen.getByRole('img', {name: 'Đi sau 7 commit, đi trước 2 commit'});
    expect(within(bar).getByText('7')).toBeInTheDocument();
    expect(within(bar).getByText('2')).toBeInTheDocument();
  });
});

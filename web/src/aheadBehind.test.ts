import {describe, expect, it} from 'vitest';

import {aheadBehindText} from './lib/aheadBehind';

describe('aheadBehindText (cau kieu GitHub bang tieng Viet)', () => {
  it('ca truoc va sau', () => {
    expect(aheadBehindText('sua-nha-x', 'main', 2, 6)).toBe(
      'sua-nha-x đi trước main 2 commit và đi sau 6 commit',
    );
  });

  it('chi truoc', () => {
    expect(aheadBehindText('sua-nha-x', 'main', 3, 0)).toBe('sua-nha-x đi trước main 3 commit');
  });

  it('chi sau', () => {
    expect(aheadBehindText('sua-nha-x', 'main', 0, 6)).toBe('sua-nha-x đi sau main 6 commit');
  });

  it('giong het nhau', () => {
    expect(aheadBehindText('main', 'main', 0, 0)).toBe('hai vế giống hệt nhau');
  });
});

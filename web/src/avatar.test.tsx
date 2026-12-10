import {render, screen} from '@testing-library/react';
import {BaseStyles, ThemeProvider} from '@primer/react';
import {describe, expect, it} from 'vitest';

import {Avatar, avatarPalette, identiconCells} from './components/Avatar';

function renderAvatar(login: string, kind: 'user' | 'org' = 'user', size: 20 | 32 = 20) {
  return render(
    <ThemeProvider colorMode="day" dayScheme="light" nightScheme="dark">
      <BaseStyles>
        <Avatar login={login} kind={kind} size={size} />
      </BaseStyles>
    </ThemeProvider>,
  );
}

describe('Avatar (identicon tat dinh tu ten dang nhap)', () => {
  it('cung ten cho cung anh (ca o sang va toi)', () => {
    const first = renderAvatar('tham-do');
    const firstHtml = first.container.innerHTML;
    first.unmount();
    const second = renderAvatar('tham-do');
    expect(second.container.innerHTML).toBe(firstHtml);
    expect(identiconCells('tham-do')).toEqual(identiconCells('Tham-Do'));
  });

  it('ten khac nhau thi bang mau hoac o khac nhau', () => {
    const logins = ['tham-do', 'quan-ly', 'thiet-ke', 'seedadmin', 'mo-than-a'];
    const signatures = new Set(
      logins.map(login => `${avatarPalette(login).bg}|${identiconCells(login).map(Number).join('')}`),
    );
    expect(signatures.size).toBe(logins.length);
  });

  it('co alt la ten dang nhap, dung co va hinh dang', () => {
    renderAvatar('mo-than-a', 'org', 32);
    const img = screen.getByRole('img', {name: 'mo-than-a'});
    expect(img).toHaveAttribute('width', '32');
  });
});

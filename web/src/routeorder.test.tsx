import {matchRoutes} from 'react-router-dom';
import {describe, expect, it} from 'vitest';

import {appRoutes} from './App';

function matched(path: string): Array<string | undefined> {
  const matches = matchRoutes(appRoutes, path) ?? [];
  return matches.map(match => (match.route as {path?: string}).path);
}

describe('thu tu route (P6-11): /:owner khong de route co dinh)', () => {
  it.each(['/login', '/signup', '/new', '/terms', '/privacy', '/orgs/new', '/settings/tokens', '/admin/users'])(
    'route co dinh %s thang truoc /:owner',
    path => {
      const paths = matched(path);
      expect(paths[paths.length - 1]).not.toBe('/:owner');
      expect(paths).not.toContain('/:owner');
    },
  );

  it('/:mo-than-a vao trang ho so', () => {
    expect(matched('/mo-than-a')).toContain('/:owner');
  });

  it('/:owner/:repo van vao trang repo, khong phai ho so', () => {
    const paths = matched('/mo-than-a/hien-trang');
    expect(paths).toContain('/:owner/:repo');
    expect(paths).not.toContain('/:owner');
  });

  it('/orgs/:org cu van vao duoc', () => {
    expect(matched('/orgs/mo-than-a')).toContain('/orgs/:org');
  });
});

/**
 * Nhãn tiếng Việt cho nguồn quyền (`GET …/permission`).
 */
export const SOURCE_INFO: Record<string, string> = {
  owner: 'chủ kho bản vẽ',
  'org-owner': 'Owner tổ chức',
  'site-admin': 'site admin',
  'org-base': 'quyền mặc định tổ chức',
  team: 'team',
  collaborator: 'cộng tác viên',
  public: 'repo public',
};

/** Diễn giải danh sách nguồn quyền thành chuỗi đọc được. */
export function describeSources(sources: string[]): string {
  if (sources.length === 0) return 'không rõ nguồn';
  return sources.map(source => SOURCE_INFO[source] ?? source).join(', ');
}

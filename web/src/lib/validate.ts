/** Validation phía client cho form tạo repo (trùng quy tắc server, nhưng server vẫn là chuẩn). */
export function validateRepoName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return 'Tên kho bản vẽ không được để trống.';
  if (trimmed.length > 100) return 'Tên kho bản vẽ tối đa 100 ký tự.';
  if (!/^[A-Za-z0-9._-]+$/.test(trimmed)) {
    return 'Tên kho bản vẽ chỉ gồm chữ cái, số và . _ - .';
  }
  return null;
}

export function validateDescription(description: string): string | null {
  if (description.length > 500) return 'Mô tả tối đa 500 ký tự.';
  return null;
}

export function validateLoginForm(username: string, password: string): {username?: string; password?: string} {
  const errors: {username?: string; password?: string} = {};
  if (username.trim().length === 0) errors.username = 'Tên đăng nhập không được để trống.';
  if (password.length === 0) errors.password = 'Mật khẩu không được để trống.';
  return errors;
}

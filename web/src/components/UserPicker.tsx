import {useState} from 'react';
import {Box, FormControl, Select, Text, TextInput} from '@primer/react';

import type {Account} from '../api/client';
import {useSearchUsers} from '../api/queries';
import {Avatar} from './Avatar';
import {BASE_PERMISSION_INFO, ORG_ROLE_INFO, PERMISSION_INFO, type BasePermission, type OrgRole, type RepoPermission} from '../lib/permissions';

/**
 * Chọn người dùng: hai chế độ, đều KHÔNG cho gõ tay tên không tồn tại
 * (bắt buộc chọn từ kết quả).
 * - `search`: tìm toàn hệ thống qua `GET /users?q=` (thêm thành viên tổ chức).
 * - `list`: lọc trong danh sách cho sẵn (thêm thành viên team từ tổ chức).
 */
export function UserPicker({
  mode,
  options,
  onPick,
  label,
}: {
  mode: 'search' | 'list';
  options?: Account[];
  onPick: (account: Account) => void;
  label: string;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Account | null>(null);
  const searchQuery = useSearchUsers(query, mode === 'search');

  const results: Account[] =
    mode === 'search'
      ? (searchQuery.data ?? [])
      : (options ?? []).filter(account => {
          const needle = query.trim().toLowerCase();
          if (needle === '') return true;
          return (
            account.login.toLowerCase().includes(needle) ||
            (account.displayName ?? '').toLowerCase().includes(needle)
          );
        });

  function choose(account: Account) {
    setPicked(account);
    onPick(account);
    setQuery('');
  }

  return (
    <Box>
      <FormControl>
        <FormControl.Label>{label}</FormControl.Label>
        <TextInput
          value={query}
          onChange={e => {
            setQuery(e.target.value);
          }}
          placeholder="Gõ để tìm…"
          block
          aria-label={label}
        />
      </FormControl>
      {mode === 'search' && searchQuery.isLoading && query.trim() !== '' ? (
        <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block', mt: 1}}>Đang tìm…</Text>
      ) : null}
      {query.trim() !== '' && results.length > 0 ? (
        <Box
          as="ul"
          sx={{
            listStyle: 'none',
            m: 0,
            mt: 1,
            p: 0,
            border: 1,
            borderColor: 'border.default',
            borderRadius: 2,
            maxHeight: '200px',
            overflowY: 'auto',
          }}
        >
          {results.slice(0, 10).map(account => (
            <Box
              as="li"
              key={account.id}
              sx={{borderBottom: '1px solid var(--borderColor-default)', '&:last-child': {borderBottom: 0}}}
            >
              <Box
                as="button"
                type="button"
                onClick={() => {
                  choose(account);
                }}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                  width: '100%',
                  textAlign: 'left',
                  bg: 'transparent',
                  border: 0,
                  color: 'fg.default',
                  font: 'inherit',
                  cursor: 'pointer',
                  p: 2,
                  '&:focus-visible': {outline: '2px solid var(--fgColor-accent)', outlineOffset: '2px'},
                }}
              >
                <Avatar login={account.login} kind="user" size={20} />
                <Box>
                  <Text sx={{fontWeight: '600', fontSize: 1, display: 'block'}}>{account.login}</Text>
                  {account.displayName !== undefined && account.displayName !== '' ? (
                    <Text sx={{color: 'fg.muted', fontSize: 1}}>{account.displayName}</Text>
                  ) : null}
                </Box>
              </Box>
            </Box>
          ))}
        </Box>
      ) : null}
      {query.trim() !== '' &&
      ((mode === 'search' && searchQuery.isSuccess) || mode === 'list') &&
      results.length === 0 ? (
        <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block', mt: 1}}>
          Không tìm thấy ai. Chỉ chọn được tài khoản có sẵn.
        </Text>
      ) : null}
      {picked !== null && query.trim() === '' ? (
        <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block', mt: 1}}>Đã chọn: {picked.login}</Text>
      ) : null}
    </Box>
  );
}

/** Chọn vai trò tổ chức Owner/Member. */
export function RoleSelect({
  value,
  onChange,
  label,
}: {
  value: OrgRole;
  onChange: (role: OrgRole) => void;
  label: string;
}) {
  return (
    <FormControl>
      <FormControl.Label>{label}</FormControl.Label>
      <Select
        aria-label={label}
        value={value}
        onChange={e => {
          const next = e.target.value;
          if (next === 'owner' || next === 'member') onChange(next);
        }}
      >
        {(Object.keys(ORG_ROLE_INFO) as OrgRole[]).map(role => (
          <Select.Option key={role} value={role}>
            {ORG_ROLE_INFO[role].label} — {ORG_ROLE_INFO[role].description}
          </Select.Option>
        ))}
      </Select>
    </FormControl>
  );
}

/** Chọn mức quyền repo (5 mức GitHub). */
export function PermissionSelect({
  value,
  onChange,
  label,
}: {
  value: RepoPermission;
  onChange: (permission: RepoPermission) => void;
  label: string;
}) {
  return (
    <FormControl>
      <FormControl.Label>{label}</FormControl.Label>
      <Select
        aria-label={label}
        value={value}
        onChange={e => {
          const next = e.target.value;
          if (next === 'read' || next === 'triage' || next === 'write' || next === 'maintain' || next === 'admin') {
            onChange(next);
          }
        }}
      >
        {(Object.keys(PERMISSION_INFO) as RepoPermission[]).map(level => (
          <Select.Option key={level} value={level}>
            {PERMISSION_INFO[level].label} — {PERMISSION_INFO[level].description}
          </Select.Option>
        ))}
      </Select>
    </FormControl>
  );
}

/** Chọn quyền mặc định của tổ chức. */
export function BasePermissionSelect({
  value,
  onChange,
  label,
}: {
  value: BasePermission;
  onChange: (permission: BasePermission) => void;
  label: string;
}) {
  return (
    <FormControl>
      <FormControl.Label>{label}</FormControl.Label>
      <Select
        aria-label={label}
        value={value}
        onChange={e => {
          const next = e.target.value;
          if (next === 'none' || next === 'read' || next === 'write' || next === 'admin') {
            onChange(next);
          }
        }}
      >
        {(Object.keys(BASE_PERMISSION_INFO) as BasePermission[]).map(level => (
          <Select.Option key={level} value={level}>
            {BASE_PERMISSION_INFO[level].label} — {BASE_PERMISSION_INFO[level].description}
          </Select.Option>
        ))}
      </Select>
    </FormControl>
  );
}

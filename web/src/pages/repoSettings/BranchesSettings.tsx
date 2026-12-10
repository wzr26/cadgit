import {useState} from 'react';
import {Box, Button, Checkbox, Flash, FormControl, Heading, Label, Text, TextInput} from '@primer/react';
import {useParams} from 'react-router-dom';

import {ApiError} from '../../api/client';
import {useMyPermission, useRepo} from '../../api/queries';
import {
  useBranchProtections,
  useDeleteBranchProtection,
  useSaveBranchProtection,
} from '../../api/protectionQueries';
import {RepoHeader} from '../../components/RepoHeader';
import {RepoTabsBar} from '../../components/RepoTabsBar';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../../components/states';
import type {BranchRule} from '../../lib/branchProtection';
import {hasPermissionAtLeast} from '../../lib/permissions';

/** Kiểm tra mẫu ở phía giao diện (server kiểm lại và là nơi quyết định). */
function patternError(pattern: string): string | null {
  if (pattern.length === 0) return 'Nhập tên nhánh hoặc mẫu, ví dụ main hoặc release/*.';
  if (pattern.length > 100) return 'Mẫu nhánh tối đa 100 ký tự.';
  if (pattern.includes('*') && (!pattern.endsWith('*') || pattern.indexOf('*') !== pattern.length - 1)) {
    return 'Dấu * chỉ được đứng cuối mẫu, ví dụ release/*.';
  }
  return null;
}

/**
 * Quy tắc bảo vệ nhánh (cần Admin, P7-03). Có thể chặn push trực tiếp để nhánh
 * chỉ nhận thay đổi qua pull request, và đặt số lượt duyệt. Chưa có tính năng
 * duyệt, nên số lượt > 0 thì nhánh không merge được; giao diện nói rõ điều này.
 */
export function BranchesSettings() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repo = params.repo ?? '';

  const repoQuery = useRepo(owner, repo);
  const permissionQuery = useMyPermission(owner, repo, repoQuery.isSuccess);
  const permission = permissionQuery.data?.permission ?? repoQuery.data?.myPermission ?? null;
  const isAdmin = hasPermissionAtLeast(permission, 'admin');
  const rulesQuery = useBranchProtections(owner, repo, repoQuery.isSuccess && isAdmin);

  if (repoQuery.isLoading) return <LoadingState label="Đang tải kho bản vẽ…" />;
  if (repoQuery.isError) {
    const error = repoQuery.error;
    if (error instanceof ApiError && (error.status === 404 || error.status === 401)) {
      return <NoAccessState title="Không tìm thấy kho bản vẽ" />;
    }
    return (
      <ErrorState
        message="Không tải được kho bản vẽ."
        onRetry={() => {
          void repoQuery.refetch();
        }}
      />
    );
  }
  const data = repoQuery.data;
  if (data === undefined) return <LoadingState label="Đang tải kho bản vẽ…" />;

  if (!isAdmin) {
    return (
      <Box>
        <RepoHeader repo={data} />
        <RepoTabsBar repo={data} current="settings" />
        <Box sx={{py: 3}}>
          <NoAccessState
            title="Không có quyền"
            hint={<>Quy tắc nhánh cần quyền Admin; quyền của bạn: {permission ?? 'không có'}.</>}
          />
        </Box>
      </Box>
    );
  }

  return (
    <Box>
      <RepoHeader repo={data} />
      <RepoTabsBar repo={data} current="settings" />
      <Box sx={{py: 3}}>
        <Heading as="h2" sx={{fontSize: 2, mb: 1}}>
          Branch protection rules
        </Heading>
        <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block', mb: 3}}>
          Quy tắc áp theo tên nhánh, kể cả nhánh tạo sau này nếu khớp mẫu có *. Quy tắc cụ thể hơn thắng.
          Admin vẫn bị áp quy tắc, nên muốn đổi nhánh được bảo vệ phải sửa quy tắc trước.
        </Text>
        <RuleForm
          owner={owner}
          repo={data.name}
          rules={rulesQuery.data ?? []}
        />
        <RuleList owner={owner} repo={data.name} query={rulesQuery} />
      </Box>
    </Box>
  );
}

function RuleForm({owner, repo, rules}: {owner: string; repo: string; rules: BranchRule[]}) {
  const save = useSaveBranchProtection(owner, repo);
  const [pattern, setPattern] = useState('');
  const [requirePR, setRequirePR] = useState(true);
  const [approvals, setApprovals] = useState('0');
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const trimmed = pattern.trim();
  const approvalsNumber = Number(approvals);
  const approvalsValid = Number.isInteger(approvalsNumber) && approvalsNumber >= 0 && approvalsNumber <= 100;

  function submit() {
    setFormError(null);
    setSaved(null);
    const problem = patternError(trimmed);
    if (problem !== null) return setFormError(problem);
    if (!approvalsValid) return setFormError('Số lượt duyệt là số nguyên từ 0 đến 100.');
    save.mutate(
      {pattern: trimmed, requirePullRequest: requirePR, requiredApprovals: approvalsNumber},
      {
        onSuccess: () => {
          setSaved(`Đã lưu quy tắc cho ${trimmed}.`);
          setPattern('');
        },
        onError: error => setFormError(error instanceof ApiError ? error.message : 'Lưu quy tắc thất bại.'),
      },
    );
  }

  return (
    <Box sx={{mb: 4, p: 3, border: 1, borderColor: 'border.default', borderRadius: 2}}>
      <Heading as="h3" sx={{fontSize: 1, mb: 2}}>
        Thêm hoặc sửa quy tắc
      </Heading>
      {formError !== null ? (
        <Flash variant="danger" sx={{mb: 3}} role="alert">
          {formError}
        </Flash>
      ) : null}
      {saved !== null ? (
        <Flash variant="success" sx={{mb: 3}} role="status">
          {saved}
        </Flash>
      ) : null}
      <FormControl sx={{mb: 3}}>
        <FormControl.Label>Mẫu nhánh</FormControl.Label>
        <TextInput
          value={pattern}
          onChange={event => setPattern(event.target.value)}
          placeholder="main hoặc release/*"
          sx={{width: '100%', maxWidth: '360px'}}
        />
        <FormControl.Caption>
          Tên đầy đủ hoặc mẫu kết thúc bằng *. Đang có {rules.length} quy tắc.
        </FormControl.Caption>
      </FormControl>
      <FormControl sx={{mb: 3}}>
        <Checkbox checked={requirePR} onChange={event => setRequirePR(event.target.checked)} />
        <FormControl.Label>Chỉ cho cập nhật qua pull request (chặn push trực tiếp và xóa nhánh)</FormControl.Label>
      </FormControl>
      <FormControl sx={{mb: 3}}>
        <FormControl.Label>Số lượt duyệt tối thiểu</FormControl.Label>
        <TextInput
          type="number"
          value={approvals}
          min={0}
          max={100}
          onChange={event => setApprovals(event.target.value)}
          sx={{width: '120px'}}
        />
        <FormControl.Caption>
          Tính năng duyệt pull request chưa có. Khi lớn hơn 0, nhánh này không merge được cho đến khi có tính năng duyệt.
        </FormControl.Caption>
      </FormControl>
      <Button variant="primary" onClick={submit} disabled={save.isPending} loading={save.isPending}>
        Lưu quy tắc
      </Button>
    </Box>
  );
}

function RuleList({
  owner,
  repo,
  query,
}: {
  owner: string;
  repo: string;
  query: ReturnType<typeof useBranchProtections>;
}) {
  const remove = useDeleteBranchProtection(owner, repo);
  const [error, setError] = useState<string | null>(null);

  if (query.isLoading) return <LoadingState label="Đang tải quy tắc…" />;
  if (query.isError) {
    return (
      <ErrorState
        message="Không tải được quy tắc bảo vệ nhánh."
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  const rules = query.data ?? [];
  if (rules.length === 0) {
    return <EmptyState title="Chưa có quy tắc bảo vệ nào" description="Nhánh chưa được bảo vệ." />;
  }
  return (
    <Box>
      {error !== null ? (
        <Flash variant="danger" sx={{mb: 3}} role="alert">
          {error}
        </Flash>
      ) : null}
      <Box
        as="ul"
        sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2}}
      >
        {rules.map(rule => (
          <Box
            as="li"
            key={rule.pattern}
            sx={{p: 2, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', borderBottom: '1px solid var(--borderColor-default)', '&:last-child': {borderBottom: 0}}}
          >
            <Text sx={{fontWeight: '600', fontFamily: 'mono'}}>{rule.pattern}</Text>
            {rule.requirePullRequest ? <Label variant="success" size="small">Chỉ qua pull request</Label> : null}
            {rule.requiredApprovals > 0 ? (
              <Label variant="attention" size="small">Cần {rule.requiredApprovals} lượt duyệt</Label>
            ) : null}
            <Box sx={{flexGrow: 1}} />
            <Button
              size="small"
              variant="danger"
              disabled={remove.isPending}
              onClick={() => {
                setError(null);
                remove.mutate(rule.pattern, {
                  onError: err => setError(err instanceof ApiError ? err.message : 'Bỏ quy tắc thất bại.'),
                });
              }}
            >
              Bỏ quy tắc
            </Button>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

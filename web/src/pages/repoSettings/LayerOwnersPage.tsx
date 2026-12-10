import {useState} from 'react';
import {Box, Button, Flash, FormControl, Heading, Text, TextInput} from '@primer/react';
import {useParams} from 'react-router-dom';

import {ApiError} from '../../api/client';
import {
  useDeleteLayerOwners,
  useLayerOwners,
  useSetLayerOwners,
  type LayerOwnerInput,
  type LayerOwnerRule,
} from '../../api/layerOwnerQueries';
import {useMyPermission, useRepo} from '../../api/queries';
import {RepoHeader} from '../../components/RepoHeader';
import {RepoTabsBar} from '../../components/RepoTabsBar';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../../components/states';
import {hasPermissionAtLeast} from '../../lib/permissions';

/** "an, team:doi-thiet-ke" thành danh sách chủ; mục `team:` là slug team của tổ chức. */
export function parseOwners(text: string): LayerOwnerInput[] {
  const out: LayerOwnerInput[] = [];
  for (const part of text.split(/[,;\s]+/)) {
    const item = part.trim();
    if (item === '') continue;
    if (item.toLowerCase().startsWith('team:')) {
      const slug = item.slice(5).trim();
      if (slug !== '') out.push({kind: 'team', slug});
    } else {
      out.push({kind: 'user', login: item.replace(/^@/, '')});
    }
  }
  return out;
}

function ownersText(rule: LayerOwnerRule): string {
  return rule.owners.map(o => (o.kind === 'team' ? `team:${o.name}` : o.name)).join(', ');
}

/**
 * Cài đặt chủ sở hữu layer (cần Admin; D48). Gán layer hoặc mẫu `TIỀN_TỐ_*` cho
 * người hoặc team. Chỉ để cảnh báo: không bao giờ chặn push hay merge.
 */
export function LayerOwnersPage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repo = params.repo ?? '';

  const repoQuery = useRepo(owner, repo);
  const permissionQuery = useMyPermission(owner, repo, repoQuery.isSuccess);
  const setMutation = useSetLayerOwners(owner, repo);
  const deleteMutation = useDeleteLayerOwners(owner, repo);
  const [pattern, setPattern] = useState('');
  const [owners, setOwners] = useState('');
  const [message, setMessage] = useState<{kind: 'danger' | 'success'; text: string} | null>(null);

  const permission = permissionQuery.data?.permission ?? repoQuery.data?.myPermission ?? null;
  const isAdmin = hasPermissionAtLeast(permission, 'admin');
  const rulesQuery = useLayerOwners(owner, repo, repoQuery.isSuccess && isAdmin);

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
            hint={<>Trang chủ sở hữu layer cần quyền Admin; quyền của bạn: {permission ?? 'không có'}.</>}
          />
        </Box>
      </Box>
    );
  }

  const rules = rulesQuery.data ?? [];

  async function save() {
    setMessage(null);
    const parsed = parseOwners(owners);
    if (pattern.trim() === '') {
      setMessage({kind: 'danger', text: 'Nhập tên layer hoặc mẫu, ví dụ HIEN_TRANG_*.'});
      return;
    }
    if (parsed.length === 0) {
      setMessage({kind: 'danger', text: 'Nhập ít nhất một chủ (tên người dùng, hoặc team:tên-team).'});
      return;
    }
    try {
      await setMutation.mutateAsync({pattern: pattern.trim(), owners: parsed});
      setMessage({kind: 'success', text: 'Đã lưu. Quy tắc mới chỉ áp dụng cho commit nạp từ giờ.'});
      setPattern('');
      setOwners('');
    } catch (error) {
      setMessage({kind: 'danger', text: error instanceof ApiError ? error.message : 'Lưu thất bại.'});
    }
  }

  return (
    <Box>
      <RepoHeader repo={data} />
      <RepoTabsBar repo={data} current="settings" />
      <Box sx={{py: 3}}>
        <Heading as="h2" sx={{fontSize: 2, mb: 1}}>
          Chủ sở hữu layer
        </Heading>
        <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block', mb: 3}}>
          Gán layer (hoặc mẫu kết thúc bằng *, ví dụ HIEN_TRANG_*) cho người hoặc team để mọi người biết layer này của
          ai. Commit sửa layer của đội khác được gắn cờ cảnh báo; push và merge vẫn luôn được phép. Mẫu cụ thể hơn
          thắng. Đổi quy tắc không sửa cờ của commit đã nạp.
        </Text>
        {message !== null ? (
          <Flash variant={message.kind} sx={{mb: 3}} role={message.kind === 'danger' ? 'alert' : 'status'}>
            {message.text}
          </Flash>
        ) : null}

        <Box sx={{display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'flex-end', mb: 4}}>
          <FormControl>
            <FormControl.Label>Layer hoặc mẫu</FormControl.Label>
            <TextInput
              value={pattern}
              onChange={event => {
                setPattern(event.target.value);
              }}
              placeholder="HIEN_TRANG_*"
              className="mono"
            />
          </FormControl>
          <FormControl>
            <FormControl.Label>Chủ sở hữu</FormControl.Label>
            <TextInput
              value={owners}
              onChange={event => {
                setOwners(event.target.value);
              }}
              placeholder="an, team:doi-thiet-ke"
              sx={{minWidth: '280px'}}
            />
            <FormControl.Caption>
              Tên người dùng, cách nhau dấu phẩy; team ghi dạng team:tên-team (chỉ kho của tổ chức).
            </FormControl.Caption>
          </FormControl>
          <Button
            variant="primary"
            disabled={setMutation.isPending}
            onClick={() => {
              void save();
            }}
          >
            Lưu quy tắc
          </Button>
        </Box>

        {rulesQuery.isLoading ? (
          <LoadingState label="Đang tải quy tắc…" />
        ) : rulesQuery.isError ? (
          <ErrorState
            message="Không tải được danh sách quy tắc."
            onRetry={() => {
              void rulesQuery.refetch();
            }}
          />
        ) : rules.length === 0 ? (
          <EmptyState title="Chưa có layer nào được gán chủ" />
        ) : (
          <Box
            as="ul"
            sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2}}
          >
            {rules.map(rule => (
              <Box
                as="li"
                key={rule.pattern}
                sx={{
                  p: 2,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  flexWrap: 'wrap',
                  borderBottom: '1px solid var(--borderColor-default)',
                  '&:last-child': {borderBottom: 0},
                }}
              >
                <Text className="mono" sx={{fontWeight: '600'}}>
                  {rule.pattern}
                </Text>
                <Text sx={{color: 'fg.muted', fontSize: 1}}>{ownersText(rule)}</Text>
                <Box sx={{flexGrow: 1}} />
                <Button
                  size="small"
                  aria-label={`Sửa quy tắc ${rule.pattern}`}
                  onClick={() => {
                    setPattern(rule.pattern);
                    setOwners(ownersText(rule));
                  }}
                >
                  Sửa
                </Button>
                <Button
                  size="small"
                  variant="danger"
                  disabled={deleteMutation.isPending}
                  aria-label={`Bỏ quy tắc ${rule.pattern}`}
                  onClick={() => {
                    setMessage(null);
                    deleteMutation.mutate(rule.pattern, {
                      onError: error =>
                        setMessage({kind: 'danger', text: error instanceof ApiError ? error.message : 'Gỡ thất bại.'}),
                    });
                  }}
                >
                  Gỡ
                </Button>
              </Box>
            ))}
          </Box>
        )}
      </Box>
    </Box>
  );
}

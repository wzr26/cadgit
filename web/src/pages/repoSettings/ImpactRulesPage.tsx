import {useState} from 'react';
import {Box, Button, Flash, FormControl, Heading, Text, TextInput} from '@primer/react';
import {PencilIcon, TrashIcon} from '@primer/octicons-react';
import {useParams} from 'react-router-dom';

import {ApiError} from '../../api/client';
import {
  useDeleteImpactRule,
  useImpactRules,
  useSaveImpactRule,
  type ImpactRule,
} from '../../api/impactQueries';
import {useMyPermission, useRepo} from '../../api/queries';
import {RepoHeader} from '../../components/RepoHeader';
import {RepoTabsBar} from '../../components/RepoTabsBar';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../../components/states';
import {hasPermissionAtLeast} from '../../lib/permissions';

interface Draft {
  id?: number;
  source: string;
  target: string;
  distance: string;
}

const EMPTY: Draft = {source: '', target: '', distance: ''};

/** Kiểm tra form quy tắc; trả thông báo lỗi tiếng Việt hoặc `null`. */
export function validateRuleDraft(draft: Draft): string | null {
  if (draft.source.trim() === '' || draft.target.trim() === '') {
    return 'Nhập mẫu layer nguồn và layer phụ thuộc (ví dụ HIEN_TRANG_*).';
  }
  if (draft.source.length > 100 || draft.target.length > 100) return 'Mẫu layer tối đa 100 ký tự.';
  const distance = Number(draft.distance);
  if (draft.distance.trim() === '' || !Number.isFinite(distance) || distance < 0) {
    return 'Khoảng cách phải là số không âm.';
  }
  return null;
}

/**
 * Quy tắc ảnh hưởng theo không gian (P7-07): "layer nguồn, layer phụ thuộc,
 * khoảng cách d". Ai có Read thì xem; chỉ Admin thêm, sửa, xóa (server là hàng
 * rào cuối).
 */
export function ImpactRulesPage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repo = params.repo ?? '';
  const repoQuery = useRepo(owner, repo);
  const permissionQuery = useMyPermission(owner, repo, repoQuery.isSuccess);
  const rulesQuery = useImpactRules(owner, repo, repoQuery.isSuccess);
  const save = useSaveImpactRule(owner, repo);
  const remove = useDeleteImpactRule(owner, repo);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [formError, setFormError] = useState<string | null>(null);

  const permission = permissionQuery.data?.permission ?? repoQuery.data?.myPermission ?? null;
  const isAdmin = hasPermissionAtLeast(permission, 'admin');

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
  const units = data.units;
  const rules = rulesQuery.data ?? [];

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const problem = validateRuleDraft(draft);
    if (problem !== null) {
      setFormError(problem);
      return;
    }
    setFormError(null);
    try {
      await save.mutateAsync({
        ...(draft.id === undefined ? {} : {id: draft.id}),
        sourcePattern: draft.source.trim(),
        targetPattern: draft.target.trim(),
        distance: Number(draft.distance),
      });
      setDraft(EMPTY);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Không lưu được quy tắc.');
    }
  }

  async function drop(rule: ImpactRule) {
    setFormError(null);
    try {
      await remove.mutateAsync(rule.id);
      if (draft.id === rule.id) setDraft(EMPTY);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Không xóa được quy tắc.');
    }
  }

  return (
    <Box>
      <RepoHeader repo={data} />
      <RepoTabsBar repo={data} current="settings" />
      <Box sx={{py: 3}}>
        <Heading as="h2" sx={{fontSize: 2, mb: 1}}>
          Ảnh hưởng theo không gian
        </Heading>
        <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block', mb: 3, maxWidth: '720px'}}>
          Khi nhánh mặc định nhận commit đổi một object ở layer nguồn, các object ở layer phụ thuộc nằm trong khoảng
          cách d (tính theo đơn vị bản vẽ của kho: <strong>{units}</strong>, không phải mét trên bản đồ nền) quanh hình
          cũ hoặc hình mới của nó sẽ được đánh dấu "Cần xem lại". Mẫu layer dùng <code>*</code> làm ký tự đại diện,
          không phân biệt hoa thường.
        </Text>
        {formError !== null ? (
          <Flash variant="danger" sx={{mb: 3}} role="alert">
            {formError}
          </Flash>
        ) : null}
        {rulesQuery.isLoading ? (
          <LoadingState label="Đang tải quy tắc…" />
        ) : rulesQuery.isError ? (
          <ErrorState
            message="Không tải được quy tắc."
            onRetry={() => {
              void rulesQuery.refetch();
            }}
          />
        ) : rules.length === 0 ? (
          <EmptyState
            title="Chưa có quy tắc nào"
            description={
              isAdmin
                ? 'Thêm quy tắc đầu tiên, ví dụ HIEN_TRANG_* sang THIET_KE_* với khoảng cách 2.'
                : 'Admin của kho bản vẽ chưa cấu hình quy tắc nào.'
            }
          />
        ) : (
          <Box as="table" sx={{width: '100%', borderCollapse: 'collapse', fontSize: 1, mb: 3}}>
            <Box as="thead">
              <Box as="tr" sx={{textAlign: 'left', borderBottom: 1, borderColor: 'border.default'}}>
                <Box as="th" sx={{py: 2, pr: 2}}>Layer nguồn</Box>
                <Box as="th" sx={{py: 2, pr: 2}}>Layer phụ thuộc</Box>
                <Box as="th" sx={{py: 2, pr: 2}}>Khoảng cách d ({units})</Box>
                {isAdmin ? <Box as="th" sx={{py: 2}}><span className="sr-only">Thao tác</span></Box> : null}
              </Box>
            </Box>
            <Box as="tbody">
              {rules.map(rule => (
                <Box as="tr" key={rule.id} sx={{borderBottom: 1, borderColor: 'border.muted'}}>
                  <Box as="td" sx={{py: 2, pr: 2}}><span className="mono">{rule.sourcePattern}</span></Box>
                  <Box as="td" sx={{py: 2, pr: 2}}><span className="mono">{rule.targetPattern}</span></Box>
                  <Box as="td" sx={{py: 2, pr: 2}}>{rule.distance}</Box>
                  {isAdmin ? (
                    <Box as="td" sx={{py: 2, whiteSpace: 'nowrap'}}>
                      <Button
                        size="small"
                        variant="invisible"
                        leadingVisual={PencilIcon}
                        aria-label={`Sửa quy tắc ${rule.sourcePattern} sang ${rule.targetPattern}`}
                        onClick={() => {
                          setFormError(null);
                          setDraft({
                            id: rule.id,
                            source: rule.sourcePattern,
                            target: rule.targetPattern,
                            distance: String(rule.distance),
                          });
                        }}
                      >
                        Sửa
                      </Button>
                      <Button
                        size="small"
                        variant="danger"
                        leadingVisual={TrashIcon}
                        aria-label={`Xóa quy tắc ${rule.sourcePattern} sang ${rule.targetPattern}`}
                        disabled={remove.isPending}
                        onClick={() => {
                          void drop(rule);
                        }}
                      >
                        Xóa
                      </Button>
                    </Box>
                  ) : null}
                </Box>
              ))}
            </Box>
          </Box>
        )}
        {isAdmin ? (
          <Box
            as="form"
            onSubmit={(event: React.FormEvent) => {
              void submit(event);
            }}
            aria-label={draft.id === undefined ? 'Thêm quy tắc' : 'Sửa quy tắc'}
            sx={{display: 'flex', gap: 3, flexWrap: 'wrap', alignItems: 'flex-end'}}
          >
            <FormControl>
              <FormControl.Label>Layer nguồn</FormControl.Label>
              <TextInput
                value={draft.source}
                placeholder="HIEN_TRANG_*"
                onChange={event => {
                  setDraft({...draft, source: event.target.value});
                }}
              />
            </FormControl>
            <FormControl>
              <FormControl.Label>Layer phụ thuộc</FormControl.Label>
              <TextInput
                value={draft.target}
                placeholder="THIET_KE_*"
                onChange={event => {
                  setDraft({...draft, target: event.target.value});
                }}
              />
            </FormControl>
            <FormControl>
              <FormControl.Label>Khoảng cách d ({units})</FormControl.Label>
              <TextInput
                inputMode="decimal"
                value={draft.distance}
                placeholder="2"
                onChange={event => {
                  setDraft({...draft, distance: event.target.value});
                }}
              />
            </FormControl>
            <Button type="submit" variant="primary" disabled={save.isPending}>
              {draft.id === undefined ? 'Thêm quy tắc' : 'Lưu quy tắc'}
            </Button>
            {draft.id !== undefined ? (
              <Button
                type="button"
                onClick={() => {
                  setDraft(EMPTY);
                  setFormError(null);
                }}
              >
                Hủy sửa
              </Button>
            ) : null}
          </Box>
        ) : (
          <Text sx={{color: 'fg.muted', fontSize: 1}}>Chỉ Admin của kho bản vẽ mới sửa được quy tắc.</Text>
        )}
      </Box>
    </Box>
  );
}

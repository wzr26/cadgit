import {useEffect, useMemo, useRef, useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {Box, Button, Flash, FormControl, Heading, Link, Select, Text, TextInput} from '@primer/react';
import {Link as RouterLink, useNavigate, useParams} from 'react-router-dom';

import {ApiError} from '../../api/client';
import {useDeleteRepo, useMyPermission, useRepo} from '../../api/queries';
import {ConfirmDialog} from '../../components/ConfirmDialog';
import {
  EPSG_SUGGESTIONS,
  repoGeoref,
  scaleForUnits,
  scaleWarning,
} from '../../components/BasemapToggle';
import {RepoHeader} from '../../components/RepoHeader';
import {RepoTabsBar} from '../../components/RepoTabsBar';
import {ErrorState, LoadingState, NoAccessState} from '../../components/states';
import {hasPermissionAtLeast} from '../../lib/permissions';
import {describeSources} from '../../lib/permissionSources';
import {validateDescription, validateRepoName} from '../../lib/validate';

interface GeorefForm {
  epsg: string;
  originX: string;
  originY: string;
  rotationDeg: string;
  scale: string;
}

interface PatchResult {
  ok: boolean;
  fields: Record<string, string>;
  message: string;
}

/** PATCH repo trực tiếp để đọc `details.fields` của lỗi 422 (hiện dưới đúng ô). */
async function patchRepo(
  owner: string,
  repo: string,
  body: Record<string, unknown>,
): Promise<PatchResult> {
  try {
    const response = await fetch(
      `/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      {
        method: 'PATCH',
        credentials: 'include',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body),
      },
    );
    const payload = (await response.json().catch(() => null)) as {
      error?: {
        message?: string;
        details?: {fields?: Array<{path?: string; message?: string}>};
      };
    } | null;
    if (!response.ok) {
      const fields: Record<string, string> = {};
      for (const field of payload?.error?.details?.fields ?? []) {
        const key = String(field.path ?? '').replace(/^georef\./, '');
        if (key !== '') fields[key] = String(field.message ?? '');
      }
      return {ok: false, fields, message: payload?.error?.message ?? 'Lưu thất bại.'};
    }
    return {ok: true, fields: {}, message: ''};
  } catch {
    return {ok: false, fields: {}, message: 'Không nối được tới máy chủ. Hãy thử lại.'};
  }
}

function validateGeo(form: GeorefForm): Record<string, string> {
  const errors: Record<string, string> = {};
  const epsg = form.epsg.trim();
  if (epsg === '' || !/^\d+$/.test(epsg) || Number(epsg) <= 0) {
    errors.epsg = 'EPSG phải là số nguyên dương.';
  }
  for (const key of ['originX', 'originY', 'rotationDeg', 'scale'] as const) {
    const raw = form[key].trim();
    if (raw === '' || !Number.isFinite(Number(raw))) errors[key] = 'Phải là số hữu hạn.';
  }
  if (errors.rotationDeg === undefined && Math.abs(Number(form.rotationDeg)) > 360) {
    errors.rotationDeg = 'Góc xoay phải trong [-360; 360].';
  }
  if (errors.scale === undefined && Number(form.scale) <= 0) {
    errors.scale = 'Tỉ lệ phải > 0.';
  }
  return errors;
}

function meridian(value: number): string {
  return `${String(value).replace('.', ',')}°`;
}

/**
 * Cài đặt repo: mô tả (Maintain), vị trí địa lý (Maintain), tên/visibility/
 * nhánh mặc định (Admin), vùng nguy hiểm (Admin). `units` chỉ đọc.
 */
export function RepoSettingsPage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repo = params.repo ?? '';
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const repoQuery = useRepo(owner, repo);
  const permissionQuery = useMyPermission(owner, repo, repoQuery.isSuccess);
  const deleteMutation = useDeleteRepo();

  const data = repoQuery.data;
  const initialGeo = useMemo<GeorefForm>(() => {
    const g = repoGeoref(data);
    return {
      epsg: g === null ? '' : String(g.epsg),
      originX: g === null ? '' : String(g.originX),
      originY: g === null ? '' : String(g.originY),
      rotationDeg: g === null ? '0' : String(g.rotationDeg),
      scale: g === null ? String(scaleForUnits(data?.units ?? 'm') ?? 1) : String(g.scale),
    };
  }, [data]);

  const [description, setDescription] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<'private' | 'public' | null>(null);
  const [defaultBranch, setDefaultBranch] = useState<string | null>(null);
  const [geo, setGeo] = useState<GeorefForm>(initialGeo);
  const [geoDirty, setGeoDirty] = useState(false);
  const [geoRemoved, setGeoRemoved] = useState(false);
  const [geoErrors, setGeoErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setGeo(initialGeo);
    setGeoDirty(false);
    setGeoRemoved(false);
    setGeoErrors({});
  }, [initialGeo]);

  const permission = permissionQuery.data?.permission ?? data?.myPermission ?? null;
  const canMaintain = hasPermissionAtLeast(permission, 'maintain');
  const canAdmin = hasPermissionAtLeast(permission, 'admin');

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
  if (data === undefined) return <LoadingState label="Đang tải kho bản vẽ…" />;
  const repoData = data;
  if (!canMaintain) {
    return (
      <Box>
        <RepoHeader repo={repoData} />
        <RepoTabsBar repo={repoData} current="settings" />
        <Box sx={{py: 3}}>
          <NoAccessState
            title="Không có quyền"
            hint={<>Cài đặt kho bản vẽ cần quyền Maintain trở lên; quyền của bạn: {permission ?? 'không có'}.</>}
          />
        </Box>
      </Box>
    );
  }

  const effDescription = description ?? repoData.description ?? '';
  const effName = name ?? repoData.name;
  const effVisibility: 'private' | 'public' = visibility ?? repoData.visibility;
  const effBranch = defaultBranch ?? repoData.defaultBranch;
  const currentGeoref = repoGeoref(repoData);
  const scaleNote = geoRemoved ? null : scaleWarning(repoData.units, Number(geo.scale));

  function invalidateRepo() {
    void queryClient.invalidateQueries({
      queryKey: ['repo', owner.toLowerCase(), repo.toLowerCase()],
    });
    void queryClient.invalidateQueries({queryKey: ['repos']});
  }

  function changeGeo(key: keyof GeorefForm, value: string) {
    setGeo(prev => ({...prev, [key]: value}));
    setGeoDirty(true);
    setGeoRemoved(false);
    setSaved(false);
    setGeoErrors(prev => ({...prev, [key]: ''}));
  }

  async function save() {
    const badDescription = validateDescription(effDescription);
    if (badDescription !== null) {
      setFormError(badDescription);
      return;
    }
    if (canAdmin) {
      const badName = validateRepoName(effName);
      if (badName !== null) {
        setFormError(badName);
        return;
      }
    }
    const body: Record<string, unknown> = {
      description: effDescription,
      ...(canAdmin
        ? {name: effName.trim(), visibility: effVisibility, defaultBranch: effBranch.trim()}
        : {}),
    };
    if (geoDirty) {
      if (geoRemoved) {
        body.georef = null;
      } else {
        const localErrors = validateGeo(geo);
        if (Object.keys(localErrors).length > 0) {
          setGeoErrors(localErrors);
          setFormError(null);
          return;
        }
        body.georef = {
          epsg: Number(geo.epsg),
          originX: Number(geo.originX),
          originY: Number(geo.originY),
          rotationDeg: Number(geo.rotationDeg),
          scale: Number(geo.scale),
        };
      }
    }
    setFormError(null);
    setGeoErrors({});
    setSaved(false);
    setSaving(true);
    const result = await patchRepo(repoData.owner.login, repoData.name, body);
    setSaving(false);
    if (!result.ok) {
      setGeoErrors(result.fields);
      setFormError(Object.keys(result.fields).length === 0 ? result.message : null);
      return;
    }
    setSaved(true);
    setGeoDirty(false);
    setGeoRemoved(false);
    invalidateRepo();
    if (canAdmin && effName.trim() !== repoData.name) {
      navigate(`/${repoData.owner.login}/${effName.trim()}/settings`);
    }
  }

  async function removeGeoref() {
    setFormError(null);
    setGeoErrors({});
    setSaved(false);
    setSaving(true);
    const result = await patchRepo(repoData.owner.login, repoData.name, {georef: null});
    setSaving(false);
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    setGeo({
      epsg: '',
      originX: '',
      originY: '',
      rotationDeg: '0',
      scale: String(scaleForUnits(repoData.units) ?? 1),
    });
    setGeoDirty(false);
    setGeoRemoved(false);
    setSaved(true);
    invalidateRepo();
  }

  const confirmText = `${repoData.owner.login}/${repoData.name}`;

  return (
    <Box>
      <RepoHeader repo={repoData} />
      <RepoTabsBar repo={repoData} current="settings" />
      <Box sx={{py: 3, maxWidth: '640px'}}>
        <Box
          sx={{
            border: 1,
            borderColor: 'border.default',
            borderRadius: 2,
            bg: 'canvas.subtle',
            px: 3,
            py: 2,
            mb: 3,
            fontSize: 1,
          }}
        >
          Quyền của tôi: <Text sx={{fontWeight: '600'}}>{permission ?? 'không có'}</Text>
          {permissionQuery.data !== undefined && permissionQuery.data.sources.length > 0 ? (
            <> (từ {describeSources(permissionQuery.data.sources)})</>
          ) : null}
          {' · '}
          <Link as={RouterLink} to={`/${repoData.owner.login}/${repoData.name}/settings/access`}>
            Collaborators and teams
          </Link>
          {' · '}
          <Link as={RouterLink} to={`/${repoData.owner.login}/${repoData.name}/settings/branches`}>
            Branch protection rules
          </Link>
          {' · '}
          <Link as={RouterLink} to={`/${repoData.owner.login}/${repoData.name}/settings/impact`}>
            Ảnh hưởng theo không gian
          </Link>
          {' · '}
          <Link as={RouterLink} to={`/${repoData.owner.login}/${repoData.name}/settings/layers`}>
            Chủ sở hữu layer
          </Link>
        </Box>
        {formError !== null ? (
          <Flash variant="danger" sx={{mb: 3}} role="alert">
            {formError}
          </Flash>
        ) : null}
        {saved ? (
          <Flash variant="success" sx={{mb: 3}}>
            Đã lưu cài đặt.
          </Flash>
        ) : null}
        <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
          Cài đặt chung
        </Heading>
        <FormControl>
          <FormControl.Label>Mô tả</FormControl.Label>
          <TextInput
            value={effDescription}
            onChange={e => {
              setDescription(e.target.value);
              setSaved(false);
            }}
            block
          />
        </FormControl>
        {canAdmin ? (
          <>
            <Box sx={{mt: 3}}>
              <FormControl required>
                <FormControl.Label>Tên kho bản vẽ</FormControl.Label>
                <TextInput
                  value={effName}
                  onChange={e => {
                    setName(e.target.value);
                    setSaved(false);
                  }}
                  block
                />
              </FormControl>
            </Box>
            <Box sx={{mt: 3}}>
              <FormControl>
                <FormControl.Label>Visibility</FormControl.Label>
                <Select
                  aria-label="Visibility"
                  value={effVisibility}
                  onChange={e => {
                    const next = e.target.value;
                    if (next === 'private' || next === 'public') {
                      setVisibility(next);
                      setSaved(false);
                    }
                  }}
                  block
                >
                  <Select.Option value="private">Private — chỉ người có quyền mới thấy</Select.Option>
                  <Select.Option value="public">Public — ai cũng xem được</Select.Option>
                </Select>
              </FormControl>
            </Box>
            <Box sx={{mt: 3}}>
              <FormControl required>
                <FormControl.Label>Nhánh mặc định</FormControl.Label>
                <TextInput
                  value={effBranch}
                  onChange={e => {
                    setDefaultBranch(e.target.value);
                    setSaved(false);
                  }}
                  block
                />
              </FormControl>
            </Box>
          </>
        ) : null}
        <Box sx={{mt: 3}}>
          <FormControl>
            <FormControl.Label>Đơn vị bản vẽ</FormControl.Label>
            <TextInput value={repoData.units} disabled block aria-describedby="units-note" />
            <FormControl.Caption id="units-note">
              Đơn vị chốt lúc tạo kho bản vẽ và không đổi được.
            </FormControl.Caption>
          </FormControl>
        </Box>

        {canMaintain ? (
          <Box
            as="section"
            aria-label="Vị trí địa lý"
            sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, mt: 4}}
          >
            <Heading as="h3" sx={{fontSize: 1, mb: 1}}>
              Vị trí địa lý
            </Heading>
            <Text sx={{fontSize: 1, color: 'fg.muted', display: 'block', mb: 3}}>
              Gắn hệ tọa độ để bản vẽ hiện đúng chỗ trên nền OpenStreetMap. Chỉ là siêu dữ liệu,
              không đổi nội dung commit. Để trống mã EPSG nếu kho chưa có vị trí địa lý.
            </Text>
            <datalist id="cadgit-epsg-suggestions">
              {EPSG_SUGGESTIONS.map(suggestion => (
                <option key={suggestion.epsg} value={suggestion.epsg}>
                  {suggestion.label} · {meridian(suggestion.centralMeridian)}
                </option>
              ))}
            </datalist>
            <FormControl>
              <FormControl.Label>Mã EPSG</FormControl.Label>
              <TextInput
                value={geo.epsg}
                list="cadgit-epsg-suggestions"
                placeholder="Ví dụ 32648, 5897"
                onChange={e => {
                  changeGeo('epsg', e.target.value);
                }}
                block
              />
              {geoErrors.epsg ? (
                <Text role="alert" sx={{color: 'danger.fg', fontSize: 0, display: 'block'}}>
                  {geoErrors.epsg}
                </Text>
              ) : null}
              <FormControl.Caption>
                Gợi ý: 32648 (WGS 84 / UTM 48N); 3405, 3406 (VN-2000 UTM 48N, 49N); 5896–5899
                (VN-2000 múi 3°, ký hiệu zone 481, 482, 491 và Đà Nẵng). Mã phải có trong
                spatial_ref_sys của server.
              </FormControl.Caption>
            </FormControl>
            <Box sx={{display: 'flex', gap: 3, flexWrap: 'wrap', mt: 3}}>
              <Box sx={{flexGrow: 1, minWidth: '180px'}}>
                <FormControl>
                  <FormControl.Label>Gốc X</FormControl.Label>
                  <TextInput
                    value={geo.originX}
                    onChange={e => {
                      changeGeo('originX', e.target.value);
                    }}
                    block
                  />
                  {geoErrors.originX ? (
                    <Text role="alert" sx={{color: 'danger.fg', fontSize: 0, display: 'block'}}>
                      {geoErrors.originX}
                    </Text>
                  ) : null}
                </FormControl>
              </Box>
              <Box sx={{flexGrow: 1, minWidth: '180px'}}>
                <FormControl>
                  <FormControl.Label>Gốc Y</FormControl.Label>
                  <TextInput
                    value={geo.originY}
                    onChange={e => {
                      changeGeo('originY', e.target.value);
                    }}
                    block
                  />
                  {geoErrors.originY ? (
                    <Text role="alert" sx={{color: 'danger.fg', fontSize: 0, display: 'block'}}>
                      {geoErrors.originY}
                    </Text>
                  ) : null}
                </FormControl>
              </Box>
            </Box>
            <Box sx={{display: 'flex', gap: 3, flexWrap: 'wrap', mt: 3}}>
              <Box sx={{flexGrow: 1, minWidth: '180px'}}>
                <FormControl>
                  <FormControl.Label>Góc xoay (độ)</FormControl.Label>
                  <TextInput
                    value={geo.rotationDeg}
                    onChange={e => {
                      changeGeo('rotationDeg', e.target.value);
                    }}
                    block
                  />
                  {geoErrors.rotationDeg ? (
                    <Text role="alert" sx={{color: 'danger.fg', fontSize: 0, display: 'block'}}>
                      {geoErrors.rotationDeg}
                    </Text>
                  ) : null}
                </FormControl>
              </Box>
              <Box sx={{flexGrow: 1, minWidth: '180px'}}>
                <FormControl>
                  <FormControl.Label>Tỉ lệ (mét trên một đơn vị bản vẽ)</FormControl.Label>
                  <TextInput
                    value={geo.scale}
                    onChange={e => {
                      changeGeo('scale', e.target.value);
                    }}
                    block
                  />
                  {geoErrors.scale ? (
                    <Text role="alert" sx={{color: 'danger.fg', fontSize: 0, display: 'block'}}>
                      {geoErrors.scale}
                    </Text>
                  ) : null}
                  {scaleNote !== null ? (
                    <Text sx={{color: 'attention.fg', fontSize: 0, display: 'block'}}>{scaleNote}</Text>
                  ) : null}
                </FormControl>
              </Box>
            </Box>
            {currentGeoref !== null ? (
              <Button size="small" variant="danger" sx={{mt: 3}} onClick={() => void removeGeoref()}>
                Gỡ vị trí
              </Button>
            ) : null}
          </Box>
        ) : null}

        <Button
          variant="primary"
          disabled={saving}
          onClick={() => {
            void save();
          }}
          sx={{mt: 3}}
        >
          {saving ? 'Đang lưu…' : 'Lưu cài đặt'}
        </Button>
        {canAdmin ? (
          <Box sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, mt: 4}}>
            <Heading as="h3" sx={{fontSize: 1, mb: 1, color: 'danger.fg'}}>
              Vùng nguy hiểm
            </Heading>
            <Text sx={{fontSize: 1, display: 'block', mb: 2}}>
              Đổi tên và visibility ở trên; xóa kho bản vẽ thì không hoàn tác được.
            </Text>
            <Button variant="danger" ref={deleteTrigger} onClick={() => setConfirmDelete(true)}>
              Xóa kho bản vẽ {confirmText}
            </Button>
          </Box>
        ) : null}
      </Box>
      {confirmDelete ? (
        <ConfirmDialog
          title={`Xóa kho bản vẽ ${confirmText}?`}
          description="Mọi commit, nhánh và quyền của kho bản vẽ bị xóa cùng. Không hoàn tác được."
          expected={confirmText}
          confirmLabel="Xóa kho bản vẽ"
          triggerRef={deleteTrigger}
          onConfirm={() => {
            setConfirmDelete(false);
            deleteMutation.mutate(
              {owner: repoData.owner.login, repo: repoData.name, confirm: confirmText},
              {
                onSuccess: () => {
                  navigate('/');
                },
                onError: error => {
                  setFormError(error instanceof ApiError ? error.message : 'Xóa thất bại.');
                },
              },
            );
          }}
          onClose={() => {
            setConfirmDelete(false);
          }}
        />
      ) : null}
    </Box>
  );
}

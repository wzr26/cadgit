import {useState} from 'react';
import type {FormEvent} from 'react';
import {Box, Button, Flash, FormControl, Radio, RadioGroup, Select, TextInput} from '@primer/react';
import {useNavigate} from 'react-router-dom';

import {ApiError} from '../api/client';
import {useCreateRepo, useMyOrgs} from '../api/queries';
import {useAuth} from '../auth/AuthContext';
import {Breadcrumb} from '../components/Breadcrumb';
import {ErrorState, LoadingState, PageHeading} from '../components/states';
import {validateDescription, validateRepoName} from '../lib/validate';

const UNITS = ['mm', 'cm', 'm', 'km', 'in', 'ft'] as const;

function friendlyCreateError(error: unknown): {field: 'name' | 'owner' | 'form'; message: string} {
  if (error instanceof ApiError) {
    if (error.status === 409) return {field: 'name', message: 'Tên kho bản vẽ đã tồn tại với chủ sở hữu này.'};
    if (error.status === 403)
      return {field: 'owner', message: 'Bạn không có quyền tạo kho bản vẽ cho chủ sở hữu này.'};
    if (error.status === 422) return {field: 'form', message: error.message};
    if (error.code === 'network_error') return {field: 'form', message: error.message};
    return {field: 'form', message: error.message};
  }
  return {field: 'form', message: 'Tạo kho bản vẽ thất bại. Hãy thử lại.'};
}

/** Trang tạo repo: chọn chủ sở hữu, tên, mô tả, visibility, đơn vị bản vẽ. */
export function NewRepoPage() {
  const {me} = useAuth();
  const orgsQuery = useMyOrgs();
  const createMutation = useCreateRepo();
  const navigate = useNavigate();

  const [owner, setOwner] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const [units, setUnits] = useState<string>('m');
  const [nameError, setNameError] = useState<string | null>(null);
  const [ownerError, setOwnerError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  if (orgsQuery.isLoading) return <LoadingState label="Đang tải danh sách chủ sở hữu…" />;
  if (orgsQuery.isError) {
    return (
      <ErrorState
        message="Không tải được danh sách tổ chức."
        onRetry={() => {
          void orgsQuery.refetch();
        }}
      />
    );
  }

  const ownedOrgs = (orgsQuery.data ?? []).filter(org => org.myRole === 'owner');
  const ownerOptions = [
    ...(me !== null ? [{login: me.login, label: `${me.login} (cá nhân)`}] : []),
    ...ownedOrgs.map(org => ({login: org.login, label: `${org.login} (tổ chức)`})),
  ];
  const effectiveOwner = owner !== '' ? owner : (ownerOptions[0]?.login ?? '');
  // Email chưa xác thực thì server chặn tạo repo (403) — vô hiệu nút kèm lý do.
  const emailBlocked = me !== null && me.emailVerified !== true;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const badName = validateRepoName(name);
    const badDescription = validateDescription(description);
    setNameError(badName);
    setOwnerError(effectiveOwner === '' ? 'Hãy chọn chủ sở hữu.' : null);
    setFormError(badDescription);
    if (badName !== null || badDescription !== null || effectiveOwner === '') return;
    setFormError(null);
    try {
      const repo = await createMutation.mutateAsync({
        owner: effectiveOwner,
        name: name.trim(),
        description: description.trim() === '' ? undefined : description.trim(),
        visibility,
        units,
      });
      navigate(`/${repo.owner.login}/${repo.name}`);
    } catch (error) {
      const friendly = friendlyCreateError(error);
      if (friendly.field === 'name') setNameError(friendly.message);
      else if (friendly.field === 'owner') setOwnerError(friendly.message);
      else setFormError(friendly.message);
    }
  }

  return (
    <Box sx={{maxWidth: '640px'}}>
      <Breadcrumb items={[{label: 'Trang chủ', to: '/'}, {label: 'Kho bản vẽ mới'}]} />
      <PageHeading title="Tạo kho bản vẽ mới" description="Mỗi kho bản vẽ giữ toàn bộ lịch sử của một bản vẽ, quản lý phiên bản theo từng object." />
      <Box
        as="form"
        onSubmit={e => {
          void onSubmit(e);
        }}
      >
        {formError !== null ? (
          <Flash variant="danger" sx={{mb: 3}} role="alert">
            {formError}
          </Flash>
        ) : null}
        <FormControl id="new-owner">
          <FormControl.Label>Chủ sở hữu</FormControl.Label>
          <Select
            value={effectiveOwner}
            onChange={e => {
              setOwner(e.target.value);
              setOwnerError(null);
            }}
            aria-describedby={ownerError !== null ? 'new-owner-error' : undefined}
            block
          >
            {ownerOptions.map(option => (
              <Select.Option key={option.login} value={option.login}>
                {option.label}
              </Select.Option>
            ))}
          </Select>
          {ownerError !== null ? (
            <FormControl.Validation id="new-owner-error" variant="error">
              {ownerError}
            </FormControl.Validation>
          ) : null}
        </FormControl>
        <Box sx={{mt: 3}}>
          <FormControl required id="new-name">
            <FormControl.Label>Tên kho bản vẽ</FormControl.Label>
            <TextInput
              value={name}
              onChange={e => {
                setName(e.target.value);
                setNameError(null);
              }}
              placeholder="hien-trang"
              block
              validationStatus={nameError !== null ? 'error' : undefined}
              aria-describedby={nameError !== null ? 'new-name-error' : undefined}
            />
            {nameError !== null ? (
              <FormControl.Validation id="new-name-error" variant="error">
                {nameError}
              </FormControl.Validation>
            ) : (
              <FormControl.Caption>Chữ cái, số và . _ - , tối đa 100 ký tự.</FormControl.Caption>
            )}
          </FormControl>
        </Box>
        <Box sx={{mt: 3}}>
          <FormControl id="new-description">
            <FormControl.Label>Mô tả (không bắt buộc)</FormControl.Label>
            <TextInput
              value={description}
              onChange={e => {
                setDescription(e.target.value);
              }}
              block
            />
          </FormControl>
        </Box>
        <Box sx={{mt: 3}}>
          <RadioGroup name="visibility" onChange={selected => {
            if (selected === 'public' || selected === 'private') setVisibility(selected);
          }}>
            <RadioGroup.Label>Quyền xem</RadioGroup.Label>
            <FormControl>
              <Radio value="private" defaultChecked />
              <FormControl.Label>Private — chỉ người có quyền mới thấy</FormControl.Label>
            </FormControl>
            <FormControl>
              <Radio value="public" />
              <FormControl.Label>Public — ai cũng xem được</FormControl.Label>
            </FormControl>
          </RadioGroup>
        </Box>
        <Box sx={{mt: 3}}>
          <FormControl id="new-units">
            <FormControl.Label>Đơn vị bản vẽ</FormControl.Label>
            <Select
              value={units}
              onChange={e => {
                setUnits(e.target.value);
              }}
              block
            >
              {UNITS.map(unit => (
                <Select.Option key={unit} value={unit}>
                  {unit}
                </Select.Option>
              ))}
            </Select>
            <FormControl.Caption>Đơn vị chốt lúc tạo kho bản vẽ và không đổi được.</FormControl.Caption>
          </FormControl>
        </Box>
        {emailBlocked ? (
          <Flash variant="warning" sx={{mb: 3}}>
            Hãy xác thực email trước khi tạo kho bản vẽ (kiểm tra hộp thư hoặc bấm Gửi lại ở băng
            trên đầu trang).
          </Flash>
        ) : null}
        <Button
          type="submit"
          variant="primary"
          disabled={createMutation.isPending || emailBlocked}
          sx={{mt: 3}}
        >
          {createMutation.isPending ? 'Đang tạo…' : 'Tạo kho bản vẽ'}
        </Button>
      </Box>
    </Box>
  );
}

import {useRef, useState} from 'react';
import {Box, Button, Flash, FormControl, Heading, Text, TextInput} from '@primer/react';
import {useNavigate, useParams} from 'react-router-dom';

import {ApiError} from '../../api/client';
import {useDeleteOrg, useOrg, useUpdateOrg} from '../../api/queries';
import {useAuth} from '../../auth/AuthContext';
import {ConfirmDialog} from '../../components/ConfirmDialog';
import {ErrorState, LoadingState, NoAccessState} from '../../components/states';
import {BasePermissionSelect} from '../../components/UserPicker';
import type {BasePermission} from '../../lib/permissions';
import {validateDescription} from '../../lib/validate';
import {OrgShell} from './OrgShell';

/**
 * Settings tổ chức (chỉ Owner; người khác thấy 404, site admin không phải
 * Owner vẫn dùng được nhưng có nhãn rõ): quyền mặc định, mô tả; vùng nguy
 * hiểm: xóa tổ chức (gõ lại tên để xác nhận).
 */
export function OrgSettingsPage() {
  const params = useParams();
  const orgLogin = params.org ?? params.owner ?? '';
  const navigate = useNavigate();
  const {me} = useAuth();
  const orgQuery = useOrg(orgLogin);
  const updateMutation = useUpdateOrg();
  const deleteMutation = useDeleteOrg();

  const [displayName, setDisplayName] = useState<string | null>(null);
  const [description, setDescription] = useState<string | null>(null);
  const [defaultPermission, setDefaultPermission] = useState<BasePermission | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);

  const org = orgQuery.data;
  const myRole = org?.myRole ?? null;
  const isOwner = myRole === 'owner';
  const isSiteAdmin = me?.isSiteAdmin === true;

  if (orgQuery.isLoading) return <LoadingState label="Đang tải tổ chức…" />;
  if (orgQuery.isError || org === undefined) {
    return (
      <OrgShell tab="settings">
        <ErrorState
          message="Không tải được tổ chức."
          onRetry={() => {
            void orgQuery.refetch();
          }}
        />
      </OrgShell>
    );
  }
  if (!isOwner && !isSiteAdmin) {
    return (
      <OrgShell tab="settings">
        <NoAccessState title="Không có quyền" hint={<>Chỉ Owner của tổ chức mới xem được cài đặt.</>} />
      </OrgShell>
    );
  }

  const effDisplay = displayName ?? org.displayName ?? '';
  const effDescription = description ?? org.description ?? '';
  const effPermission: BasePermission =
    defaultPermission ?? (org.defaultRepoPermission as BasePermission | undefined) ?? 'read';

  async function save() {
    const badDescription = validateDescription(effDescription);
    if (badDescription !== null) {
      setFormError(badDescription);
      return;
    }
    setFormError(null);
    setSaved(false);
    try {
      await updateMutation.mutateAsync({
        org: orgLogin,
        body: {
          displayName: effDisplay.trim() === '' ? undefined : effDisplay.trim(),
          description: effDescription,
          defaultRepoPermission: effPermission,
        },
      });
      setSaved(true);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Lưu thất bại.');
    }
  }

  return (
    <OrgShell tab="settings">
      <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
        Cài đặt tổ chức
      </Heading>
      {isSiteAdmin && !isOwner ? (
        <Flash variant="warning" sx={{mb: 3}}>
          Bạn đang thao tác với quyền Site admin (không phải Owner của tổ chức này).
        </Flash>
      ) : null}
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
      <Box sx={{maxWidth: '640px'}}>
        <FormControl>
          <FormControl.Label>Tên hiển thị</FormControl.Label>
          <TextInput
            value={effDisplay}
            onChange={e => {
              setDisplayName(e.target.value);
              setSaved(false);
            }}
            block
          />
        </FormControl>
        <Box sx={{mt: 3}}>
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
        </Box>
        <Box sx={{mt: 3}}>
          <BasePermissionSelect
            value={effPermission}
            onChange={permission => {
              setDefaultPermission(permission);
              setSaved(false);
            }}
            label="Quyền mặc định của kho bản vẽ"
          />
        </Box>
        <Button
          variant="primary"
          disabled={updateMutation.isPending}
          onClick={() => {
            void save();
          }}
          sx={{mt: 3}}
        >
          {updateMutation.isPending ? 'Đang lưu…' : 'Lưu cài đặt'}
        </Button>
      </Box>
      <Box sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, mt: 4, maxWidth: '640px'}}>
        <Heading as="h3" sx={{fontSize: 1, mb: 1, color: 'danger.fg'}}>
          Vùng nguy hiểm
        </Heading>
        <Text sx={{fontSize: 1, display: 'block', mb: 2}}>
          Xóa tổ chức cùng mọi kho bản vẽ của nó. Không hoàn tác được.
        </Text>
        <Button variant="danger" ref={deleteTrigger} onClick={() => setConfirmDelete(true)}>
          Xóa tổ chức {org.login}
        </Button>
      </Box>
      {confirmDelete ? (
        <ConfirmDialog
          title={`Xóa tổ chức ${org.login}?`}
          description="Mọi kho bản vẽ của tổ chức bị xóa cùng. Hành động không hoàn tác được."
          expected={org.login}
          confirmLabel="Xóa tổ chức"
          triggerRef={deleteTrigger}
          onConfirm={() => {
            setConfirmDelete(false);
            deleteMutation.mutate(
              {org: orgLogin, confirm: org.login},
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
    </OrgShell>
  );
}

import {Box, Button, Flash, Heading, Text} from '@primer/react';
import {useState} from 'react';

import {ApiError} from '../../api/client';
import {useAuthConfig, useIdentities, useUnlinkIdentity} from '../../api/queries';
import {LoadingState, EmptyState, ErrorState} from '../../components/states';

const PROVIDER_LABEL: Record<string, string> = {
  google: 'Google',
  github: 'GitHub',
};

/**
 * Liên kết ngoài (`/settings/connections`): danh sách tài khoản Google/
 * GitHub đã liên kết, liên kết thêm (sang OAuth start), gỡ (server chặn gỡ
 * cách đăng nhập duy nhất khi chưa có mật khẩu — hiện đúng thông báo).
 */
export function AccountConnectionsPage() {
  const configQuery = useAuthConfig();
  const identitiesQuery = useIdentities();
  const unlinkMutation = useUnlinkIdentity();
  const [rowError, setRowError] = useState<string | null>(null);

  if (configQuery.isLoading || identitiesQuery.isLoading) {
    return <LoadingState label="Đang tải…" />;
  }
  if (identitiesQuery.isError) {
    return (
      <ErrorState
        message="Không tải được danh sách liên kết."
        onRetry={() => {
          void identitiesQuery.refetch();
        }}
      />
    );
  }
  const identities = identitiesQuery.data ?? [];
  const providers = configQuery.data?.oauthProviders ?? [];
  const linked = new Set(identities.map(item => item.provider));
  const unlinked = providers.filter(provider => !linked.has(provider));

  return (
    <Box sx={{maxWidth: '640px'}}>
      <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
        Liên kết ngoài
      </Heading>
      {rowError !== null ? (
        <Flash variant="danger" sx={{mb: 3}} role="alert">
          {rowError}
        </Flash>
      ) : null}
      {identities.length === 0 ? (
        <EmptyState title="Chưa liên kết tài khoản ngoài nào" />
      ) : (
        <Box
          as="ul"
          sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2, mb: 3}}
        >
          {identities.map(item => (
            <Box
              as="li"
              key={item.provider}
              sx={{p: 2, display: 'flex', alignItems: 'center', gap: 2, borderBottom: '1px solid var(--borderColor-default)', '&:last-child': {borderBottom: 0}}}
            >
              <Box>
                <Text sx={{fontWeight: '600', display: 'block'}}>{PROVIDER_LABEL[item.provider] ?? item.provider}</Text>
                {item.email !== null && item.email !== undefined && item.email !== '' ? (
                  <Text sx={{color: 'fg.muted', fontSize: 1}}>{item.email}</Text>
                ) : null}
              </Box>
              <Box sx={{flexGrow: 1}} />
              <Button
                size="small"
                variant="danger"
                disabled={unlinkMutation.isPending}
                onClick={() => {
                  setRowError(null);
                  unlinkMutation.mutate(item.provider, {
                    onError: error => {
                      setRowError(
                        error instanceof ApiError ? error.message : 'Gỡ liên kết thất bại.',
                      );
                    },
                  });
                }}
              >
                Gỡ liên kết
              </Button>
            </Box>
          ))}
        </Box>
      )}
      {unlinked.length > 0 ? (
        <Box sx={{display: 'flex', gap: 2, flexWrap: 'wrap'}}>
          {unlinked.map(provider => (
            <Button
              key={provider}
              as="a"
              href={`/api/v1/auth/oauth/${provider}/start`}
            >
              Liên kết {PROVIDER_LABEL[provider] ?? provider}
            </Button>
          ))}
        </Box>
      ) : null}
    </Box>
  );
}

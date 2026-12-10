import {MoonIcon, PlusIcon, SearchIcon, SignOutIcon, SunIcon, TriangleDownIcon} from '@primer/octicons-react';
import {
  ActionList,
  ActionMenu,
  Box,
  Button,
  Header,
  IconButton,
  Link as PrimerLink,
  Text,
  TextInput,
} from '@primer/react';
import {Link as RouterLink, useLocation, useNavigate} from 'react-router-dom';
import {useEffect, useRef, useState} from 'react';
import {useQuery} from '@tanstack/react-query';

import {api, type Repo} from '../api/client';
import {useAuth} from '../auth/AuthContext';
import {useResendEmail} from '../api/queries';
import {modeLabel, nextMode, useColorMode} from '../theme/ColorMode';
import {Avatar} from './Avatar';
import {NotificationBell} from './NotificationBell';

/** Logo riêng của cadgit (SVG tự vẽ: nút branch trên đường bản vẽ, không dùng logo GitHub). */
export function CadgitLogo() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{display: 'block'}}>
      <path d="M7 7.5v9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M7 14.5c0-3.2 4.5-2.6 7.6-3.8" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <circle cx="7" cy="5" r="2.7" fill="currentColor" />
      <circle cx="7" cy="19" r="2.7" fill="currentColor" />
      <circle cx="17" cy="10" r="2.7" fill="currentColor" />
    </svg>
  );
}

/** Nút đổi chế độ sáng/tối (theo hệ thống / sáng / tối, lưu localStorage). */
function ColorModeButton() {
  const {mode, setMode} = useColorMode();
  const upcoming = nextMode(mode);
  return (
    <IconButton
      icon={mode === 'night' ? SunIcon : MoonIcon}
      aria-label={`Chế độ màu: ${modeLabel(mode)}. Bấm để chuyển sang ${modeLabel(upcoming)}.`}
      variant="invisible"
      sx={{color: 'header.text'}}
      onClick={() => {
        setMode(upcoming);
      }}
    />
  );
}

/** Ngữ cảnh trên header: `owner / repo` ở trang repo, `owner` ở trang tổ chức. */
function HeaderContext() {
  const {pathname} = useLocation();
  const segs = pathname.split('/').filter(part => part !== '');
  const RESERVED = new Set([
    'login',
    'signup',
    'new',
    'orgs',
    'admin',
    'settings',
    'terms',
    'privacy',
    'legal',
    'verify-email',
    'password',
  ]);
  const first = segs[0];
  const second = segs[1];
  if (first === 'orgs' && second !== undefined) {
    return (
      <PrimerLink
        as={RouterLink}
        to={`/orgs/${second}`}
        sx={{color: 'header.text', fontWeight: '600', '&:hover': {textDecoration: 'none'}}}
      >
        <Text sx={{fontSize: 1, color: 'inherit'}}>{decodeURIComponent(second)}</Text>
      </PrimerLink>
    );
  }
  if (first !== undefined && second !== undefined && !RESERVED.has(first)) {
    return (
      <Box sx={{display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, fontSize: 1}}>
        <PrimerLink
          as={RouterLink}
          to={`/${first}/${second}`}
          sx={{color: 'header.text', '&:hover': {textDecoration: 'none'}}}
        >
          {decodeURIComponent(first)}
        </PrimerLink>
        <Text sx={{color: 'header.divider'}} aria-hidden="true">
          /
        </Text>
        <PrimerLink
          as={RouterLink}
          to={`/${first}/${second}`}
          sx={{color: 'header.text', fontWeight: '600', '&:hover': {textDecoration: 'none'}}}
        >
          {decodeURIComponent(second)}
        </PrimerLink>
      </Box>
    );
  }
  return null;
}

/**
 * Ô "Đi tới repo…": lọc repo người dùng thấy được qua `GET /repos?q=`,
 * Enter hoặc bấm thì tới repo. Phím `/` để focus. Không giả làm tìm kiếm toàn văn.
 */
export function RepoSearchBox({autoId}: {autoId: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const needle = query.trim();

  const resultsQuery = useQuery({
    queryKey: ['repos-search', needle],
    queryFn: () => api<Repo[]>('/repos', {query: {q: needle, limit: 10}}),
    enabled: open && needle.length > 0,
    staleTime: 30_000,
    retry: false,
  });
  const results = resultsQuery.data ?? [];

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target !== null &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (event.key === '/' && !typing) {
        event.preventDefault();
        inputRef.current?.focus();
      }
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  function goTo(owner: string, name: string) {
    setOpen(false);
    setQuery('');
    navigate(`/${owner}/${name}`);
  }

  return (
    <Box sx={{position: 'relative', width: '100%', maxWidth: '320px'}}>
      <TextInput
        ref={inputRef}
        id={autoId}
        aria-label="Đi tới kho bản vẽ"
        placeholder="Đi tới kho bản vẽ…"
        leadingVisual={SearchIcon}
        value={query}
        onChange={e => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          setOpen(true);
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && results.length > 0) {
            const first = results[0];
            if (first !== undefined) goTo(first.owner.login, first.name);
          }
        }}
        block
      />
      {open && needle.length > 0 ? (
        <Box
          sx={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            mt: 1,
            zIndex: 100,
            bg: 'canvas.overlay',
            border: 1,
            borderColor: 'border.default',
            borderRadius: 2,
            overflow: 'hidden',
          }}
        >
          {resultsQuery.isLoading ? (
            <Text sx={{fontSize: 1, color: 'fg.muted', display: 'block', p: 2}}>Đang tìm…</Text>
          ) : resultsQuery.isError ? (
            <Text sx={{fontSize: 1, color: 'fg.muted', display: 'block', p: 2}}>
              Không tìm được lúc này.
            </Text>
          ) : results.length === 0 ? (
            <Text sx={{fontSize: 1, color: 'fg.muted', display: 'block', p: 2}}>
              Không tìm thấy kho bản vẽ nào khớp “{needle}”.
            </Text>
          ) : (
            <Box as="ul" sx={{listStyle: 'none', m: 0, p: 0, maxHeight: '320px', overflowY: 'auto'}}>
              {results.map(repo => (
                <Box
                  as="li"
                  key={`${repo.owner.login}/${repo.name}`}
                  sx={{borderBottom: '1px solid var(--borderColor-default)', '&:last-child': {borderBottom: 0}}}
                >
                  <Box
                    as="button"
                    type="button"
                    onClick={() => {
                      goTo(repo.owner.login, repo.name);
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
                      '&:hover': {bg: 'actionListItem.default.hoverBg'},
                      '&:focus-visible': {outline: '2px solid var(--fgColor-accent)', outlineOffset: '-2px'},
                    }}
                  >
                    <Avatar login={repo.owner.login} kind={repo.owner.kind === 'org' ? 'org' : 'user'} size={20} />
                    <Text sx={{fontSize: 1, fontWeight: '600'}}>
                      {repo.owner.login}/{repo.name}
                    </Text>
                  </Box>
                </Box>
              ))}
            </Box>
          )}
        </Box>
      ) : null}
    </Box>
  );
}

function UserMenu() {
  const {me, logout} = useAuth();
  const navigate = useNavigate();
  if (me === null) return null;
  return (
    <ActionMenu>
      <ActionMenu.Anchor>
        <Box
          as="button"
          type="button"
          aria-label={`Menu của ${me.login}`}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            bg: 'transparent',
            border: 0,
            color: 'header.text',
            cursor: 'pointer',
            p: 1,
            borderRadius: 2,
            font: 'inherit',
            '&:focus-visible': {outline: '2px solid var(--fgColor-accent)', outlineOffset: '2px'},
          }}
        >
          <Avatar login={me.login} kind="user" size={20} />
          <TriangleDownIcon size={12} aria-hidden="true" />
        </Box>
      </ActionMenu.Anchor>
      <ActionMenu.Overlay>
        <ActionList>
          <ActionList.Item disabled>
            <ActionList.LeadingVisual>
              <Avatar login={me.login} kind="user" size={20} />
            </ActionList.LeadingVisual>
            <Text sx={{fontWeight: 'bold'}}>{me.login}</Text>
          </ActionList.Item>
          <ActionList.Divider />
          <ActionList.LinkItem href="/settings/tokens">Tokens</ActionList.LinkItem>
          {me.isSiteAdmin === true ? (
            <ActionList.LinkItem href="/admin/users">Site admin</ActionList.LinkItem>
          ) : null}
          <ActionList.Item
            onSelect={() => {
              void logout().then(() => {
                navigate('/login');
              });
            }}
          >
            <ActionList.LeadingVisual>
              <SignOutIcon />
            </ActionList.LeadingVisual>
            Đăng xuất
          </ActionList.Item>
        </ActionList>
      </ActionMenu.Overlay>
    </ActionMenu>
  );
}

/** Ô tìm repo ở khổ hẹp: nút icon mở hàng nhập liệu riêng. */
function NarrowSearch() {
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <IconButton
        icon={SearchIcon}
        aria-label="Tìm kho bản vẽ"
        aria-expanded={expanded}
        variant="invisible"
        sx={{color: 'header.text'}}
        onClick={() => {
          setExpanded(shown => !shown);
        }}
      />
      {expanded ? (
        <Header.Item full sx={{flexBasis: '100%', mr: 0}} aria-label="Tìm kho bản vẽ">
          <RepoSearchBox autoId="repo-search-narrow" />
        </Header.Item>
      ) : null}
    </>
  );
}

/**
 * Đầu trang chung (DESIGN_SYSTEM.md §2.1, kiểu GitHub): logo riêng, ngữ cảnh,
 * ô "Đi tới repo…", menu "+", nút sáng/tối, menu người dùng; chưa đăng nhập
 * thì có "Đăng nhập" và "Đăng ký".
 */
export function AppHeader() {
  const {me} = useAuth();
  return (
    <Header sx={{py: 2, flexWrap: 'wrap', rowGap: 2}}>
      <Header.Item>
        <Header.Link
          as={RouterLink}
          to="/"
          aria-label="cadgit (trang chủ)"
          sx={{color: 'header.logo', '&:hover': {textDecoration: 'none'}}}
        >
          <CadgitLogo />
        </Header.Link>
      </Header.Item>
      <Header.Item>
        <HeaderContext />
      </Header.Item>
      <Header.Item full sx={{display: ['none', 'none', 'flex'], justifyContent: 'center'}}>
        <RepoSearchBox autoId="repo-search" />
      </Header.Item>
      {me === null ? (
        <>
          <Header.Item full />
          <Header.Item sx={{mr: 0, display: ['flex', 'flex', 'none']}}>
            <NarrowSearch />
          </Header.Item>
          <Header.Item sx={{mr: 0}}>
            <Button as={RouterLink} to="/login" variant="invisible" sx={{color: 'header.text'}}>
              Đăng nhập
            </Button>
          </Header.Item>
          <Header.Item sx={{mr: 0}}>
            <Button as={RouterLink} to="/signup" variant="primary" size="small">
              Đăng ký
            </Button>
          </Header.Item>
        </>
      ) : (
        <>
          <Header.Item full sx={{display: ['none', 'none', 'block']}} />
          <Header.Item sx={{mr: 0, display: ['flex', 'flex', 'none']}}>
            <NarrowSearch />
          </Header.Item>
          <Header.Item sx={{mr: 0}}>
            <NotificationBell />
          </Header.Item>
          <Header.Item sx={{mr: 0}}>
            <ActionMenu>
              <ActionMenu.Anchor>
                <IconButton
                  icon={PlusIcon}
                  aria-label="Tạo mới"
                  variant="invisible"
                  sx={{color: 'header.text'}}
                />
              </ActionMenu.Anchor>
              <ActionMenu.Overlay>
                <ActionList>
                  <ActionList.LinkItem href="/new">Kho bản vẽ mới</ActionList.LinkItem>
                  <ActionList.LinkItem href="/orgs/new">Tổ chức mới</ActionList.LinkItem>
                </ActionList>
              </ActionMenu.Overlay>
            </ActionMenu>
          </Header.Item>
          <Header.Item sx={{mr: 0}}>
            <UserMenu />
          </Header.Item>
        </>
      )}
      <Header.Item sx={{mr: 0}}>
        <ColorModeButton />
      </Header.Item>
    </Header>
  );
}

export function PageShell({children}: {children: React.ReactNode}) {
  return (
    <Box
      sx={{minHeight: '100vh', display: 'flex', flexDirection: 'column', bg: 'canvas.default', color: 'fg.default'}}
    >
      <AppHeader />
      <UnverifiedBanner />
      <Box
        as="main"
        sx={{flexGrow: 1, width: '100%', maxWidth: '1280px', mx: 'auto', px: [3, 4, 5], py: 4}}
      >
        {children}
      </Box>
      <AppFooter />
    </Box>
  );
}

/** Chân trang: liên kết văn bản pháp lý (P8-04). */
function AppFooter() {
  return (
    <Box
      as="footer"
      sx={{borderTop: 1, borderColor: 'border.default', py: 3}}
    >
      <Box
        sx={{
          width: '100%',
          maxWidth: '1280px',
          mx: 'auto',
          px: [3, 4, 5],
          display: 'flex',
          gap: 3,
          fontSize: 1,
          color: 'fg.muted',
          flexWrap: 'wrap',
        }}
      >
        <Text>© cadgit</Text>
        <PrimerLink as={RouterLink} to="/terms" sx={{color: 'fg.muted'}}>
          Điều khoản dịch vụ
        </PrimerLink>
        <PrimerLink as={RouterLink} to="/privacy" sx={{color: 'fg.muted'}}>
          Chính sách quyền riêng tư
        </PrimerLink>
      </Box>
    </Box>
  );
}

/**
 * Băng báo email chưa xác thực trên mọi trang (có nút gửi lại). Tài khoản
 * do admin tạo (verified sẵn, email null) không hiện.
 */
function UnverifiedBanner() {
  const {me} = useAuth();
  const resendMutation = useResendEmail();
  const [sent, setSent] = useState(false);
  if (me === null || me.emailVerified === true) return null;
  if (me.email === null || me.email === undefined || me.email === '') return null;
  return (
    <Box sx={{bg: 'attention.subtle', borderBottom: 1, borderColor: 'border.default'}}>
      <Box
        sx={{
          width: '100%',
          maxWidth: '1280px',
          mx: 'auto',
          px: [3, 4, 5],
          py: 2,
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          fontSize: 1,
          flexWrap: 'wrap',
        }}
      >
        <Text sx={{fontWeight: '600'}}>Email chưa xác thực:</Text>
        <Text>Bạn chưa tạo kho bản vẽ/tổ chức và chưa đẩy commit được.</Text>
        <Box sx={{flexGrow: 1}} />
        {sent ? (
          <Text>Đã gửi mail — hãy kiểm tra hộp thư.</Text>
        ) : (
          <Button
            size="small"
            disabled={resendMutation.isPending}
            onClick={() => {
              resendMutation.mutate(undefined, {onSuccess: () => setSent(true)});
            }}
          >
            {resendMutation.isPending ? 'Đang gửi…' : 'Gửi lại mail'}
          </Button>
        )}
      </Box>
    </Box>
  );
}

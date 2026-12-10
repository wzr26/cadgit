import {useState} from 'react';
import {CheckIcon, CopyIcon, RepoCloneIcon} from '@primer/octicons-react';
import {Box, Button, Dialog, Text} from '@primer/react';

/** Lệnh clone cho repo (dùng ở hộp Clone và test). */
export function buildCloneCommand(owner: string, repo: string): string {
  return `CG_CLONE ${owner}/${repo}`;
}

/**
 * Nút Clone mở hộp hướng dẫn: lệnh `CG_CLONE`, nút sao chép thật (ghi
 * clipboard, có đường lui khi trình duyệt chặn).
 */
export function CloneBox({owner, repo, serverUrl}: {owner: string; repo: string; serverUrl: string}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const command = buildCloneCommand(owner, repo);

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(command);
    } catch {
      // Đường lui khi clipboard API bị chặn: ô nhập tạm + execCommand.
      const area = document.createElement('textarea');
      area.value = command;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setCopied(true);
    window.setTimeout(() => {
      setCopied(false);
    }, 2000);
  }

  return (
    <>
      <Button leadingVisual={RepoCloneIcon} onClick={() => setOpen(true)}>
        Clone
      </Button>
      {open ? (
        <Dialog
          title="Clone kho bản vẽ"
          onClose={() => {
            setOpen(false);
          }}
          footerButtons={[{content: 'Đóng', onClick: () => setOpen(false)}]}
        >
          <Text as="p" sx={{mt: 0}}>
            Trong AutoCAD, chạy lệnh sau để clone kho bản vẽ về bản vẽ mới (plugin
            lấy địa chỉ máy chủ từ <Text className="mono">CG_CONFIG</Text>):
          </Text>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              border: 1,
              borderColor: 'border.default',
              borderRadius: 2,
              bg: 'canvas.subtle',
              p: 2,
              mt: 2,
            }}
          >
            <Text className="mono" sx={{flexGrow: 1}}>
              {command}
            </Text>
            <Button
              size="small"
              leadingVisual={copied ? CheckIcon : CopyIcon}
              onClick={() => {
                void copyCommand();
              }}
              aria-live="polite"
            >
              {copied ? 'Đã sao chép' : 'Sao chép'}
            </Button>
          </Box>
          <Text as="p" sx={{color: 'fg.muted', fontSize: 1, mb: 0}}>
            Máy chủ: {serverUrl}
          </Text>
        </Dialog>
      ) : null}
    </>
  );
}

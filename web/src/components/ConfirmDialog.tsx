import {useState} from 'react';
import {Box, Dialog, Text, TextInput} from '@primer/react';
import {useEffect, useRef} from 'react';

/**
 * Hộp thoại xác nhận hành động nguy hiểm (gõ lại tên để xác nhận,
 * DESIGN_SYSTEM.md §8.5): tiêu đề truy cập được, focus vào ô nhập khi mở,
 * trả focus về nút gọi sau khi đóng.
 */
export function ConfirmDialog({
  title,
  description,
  expected,
  confirmLabel,
  onConfirm,
  onClose,
  triggerRef,
}: {
  title: string;
  description: string;
  expected: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  triggerRef: React.RefObject<{focus(): void} | null>;
}) {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const matched = value.trim() === expected;

  useEffect(() => {
    inputRef.current?.focus();
    return () => {
      triggerRef.current?.focus();
    };
  }, [triggerRef]);

  return (
    <Dialog
      title={title}
      onClose={onClose}
      footerButtons={[
        {content: 'Hủy', onClick: onClose},
        {content: confirmLabel, buttonType: 'danger', disabled: !matched, onClick: onConfirm},
      ]}
    >
      <Text as="p" sx={{mt: 0}}>
        {description}
      </Text>
      <Text as="p" sx={{fontSize: 1}}>
        Gõ <Text className="mono" sx={{fontWeight: '600'}}>{expected}</Text> để xác nhận:
      </Text>
      <TextInput
        ref={inputRef as React.Ref<HTMLInputElement>}
        value={value}
        onChange={e => {
          setValue(e.target.value);
        }}
        aria-label={`Gõ ${expected} để xác nhận`}
        block
      />
    </Dialog>
  );
}

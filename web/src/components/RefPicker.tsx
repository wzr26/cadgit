import {useState} from 'react';
import {Box, Button, FormControl, TextInput} from '@primer/react';

import type {Branch} from '../api/client';
import {buildRange, parseRange} from '../lib/parseRange';

/**
 * Hai ô chọn vế compare (nhánh hoặc hash): nhập tay hoặc chọn từ danh
 * sách nhánh; bấm So sánh thì URL (`?range=`) đổi theo — tải lại trang vẫn
 * đúng vì trang đọc range từ URL.
 */
export function RefPicker({
  branches,
  initialBase,
  initialHead,
  onApply,
}: {
  branches: Branch[];
  initialBase: string;
  initialHead: string;
  onApply: (range: string) => void;
}) {
  const [base, setBase] = useState(initialBase);
  const [head, setHead] = useState(initialHead);
  const [error, setError] = useState<string | null>(null);

  function datalistId(side: string): string {
    return `ref-list-${side}`;
  }

  function apply() {
    const parsed = parseRange(`${base}...${head}`);
    if (parsed === null) {
      setError('Mỗi vế phải có tên nhánh hoặc hash.');
      return;
    }
    setError(null);
    onApply(buildRange(parsed.base, parsed.head));
  }

  return (
    <Box>
      <Box sx={{display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-end'}}>
        <Box sx={{flexGrow: 1, minWidth: '200px'}}>
          <FormControl>
            <FormControl.Label>Cơ sở (base)</FormControl.Label>
            <TextInput
              value={base}
              list={datalistId('base')}
              onChange={e => {
                setBase(e.target.value);
              }}
              block
              placeholder="main hoặc hash"
            />
          </FormControl>
        </Box>
        <Box sx={{flexGrow: 1, minWidth: '200px'}}>
          <FormControl>
            <FormControl.Label>Đầu (head)</FormControl.Label>
            <TextInput
              value={head}
              list={datalistId('head')}
              onChange={e => {
                setHead(e.target.value);
              }}
              block
              placeholder="sua-nha-x hoặc hash"
            />
          </FormControl>
        </Box>
        <Button
          variant="primary"
          onClick={() => {
            apply();
          }}
        >
          So sánh
        </Button>
      </Box>
      <datalist id={datalistId('base')}>
        {branches.map(branch => (
          <option key={branch.name} value={branch.name} />
        ))}
      </datalist>
      <datalist id={datalistId('head')}>
        {branches.map(branch => (
          <option key={branch.name} value={branch.name} />
        ))}
      </datalist>
      {error !== null ? (
        <Box sx={{color: 'danger.fg', fontSize: 1, mt: 1}} role="alert">
          {error}
        </Box>
      ) : null}
    </Box>
  );
}

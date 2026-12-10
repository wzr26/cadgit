import type {IconProps} from '@primer/octicons-react';
import {UnderlineNav} from '@primer/react';
import {Link} from 'react-router-dom';

export interface RepoTab {
  id: string;
  label: string;
  to: string;
  icon?: React.FunctionComponent<IconProps>;
  count?: number;
  current?: boolean;
}

/**
 * Điều hướng repo (DESIGN_SYSTEM.md §4.2, github.com).
 *
 * Quy tắc: CHỈ hiện tab có trang thật, không hiện tab giữ chỗ ("sắp có").
 * Số đếm chỉ hiện khi có số thật (không hiện số giả, không hiện 0 khi chưa
 * biết — DESIGN_SYSTEM.md §4.2). Dùng prop `icon`/`counter` của Primer để
 * không phá cấu trúc con bên trong.
 */
export function RepoTabs({tabs}: {tabs: RepoTab[]}) {
  return (
    <UnderlineNav
      aria-label="Điều hướng kho bản vẽ"
      sx={{
        mt: 2,
        // Căn chữ tab đầu thẳng với tên repo như github.com: bỏ đệm trái
        // của khung (biến thể inset của Primer) và của mục đầu tiên.
        paddingLeft: 0,
        '& li:first-child > a': {paddingLeft: 0},
      }}
    >
      {tabs.map(tab => (
        <UnderlineNav.Item
          key={tab.id}
          as={Link}
          to={tab.to}
          aria-current={tab.current === true ? 'page' : undefined}
          icon={tab.icon}
          counter={tab.count}
        >
          {tab.label}
        </UnderlineNav.Item>
      ))}
    </UnderlineNav>
  );
}

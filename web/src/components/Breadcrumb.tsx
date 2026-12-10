import {Breadcrumbs as PrimerBreadcrumbs} from '@primer/react';
import {Link} from 'react-router-dom';

export interface Crumb {
  label: string;
  to?: string;
}

/** Breadcrumb: tổ tiên điều hướng được, trang hiện tại không phải liên kết. */
export function Breadcrumb({items}: {items: Crumb[]}) {
  return (
    <PrimerBreadcrumbs sx={{mb: 2}} aria-label="Đường dẫn">
      {items.map(item =>
        item.to !== undefined ? (
          <PrimerBreadcrumbs.Item key={item.label} as={Link} to={item.to}>
            {item.label}
          </PrimerBreadcrumbs.Item>
        ) : (
          <PrimerBreadcrumbs.Item key={item.label} selected>
            {item.label}
          </PrimerBreadcrumbs.Item>
        ),
      )}
    </PrimerBreadcrumbs>
  );
}

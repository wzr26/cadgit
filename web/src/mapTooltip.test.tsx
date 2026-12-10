import {render, screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import {MapTooltip} from './components/MapTooltip';

describe('chú thích nổi trên bản đồ (P6-15)', () => {
  it('hiện đúng kiểu, layer và 8 ký tự đầu của oid', () => {
    render(
      <MapTooltip
        info={{oid: 'abcdef1234567890', entityType: 'LWPolyline', layerName: 'NHA'}}
        x={10}
        y={20}
        containerWidth={400}
        containerHeight={300}
      />,
    );
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('LWPolyline · NHA');
    expect(tooltip).toHaveTextContent('abcdef12');
    expect(tooltip).not.toHaveTextContent('abcdef1234567890');
  });

  it('bản đồ diff hiện thêm trạng thái', () => {
    render(
      <MapTooltip
        info={{oid: 'abcdef1234567890', entityType: 'Line', layerName: 'DUONG', status: 'Thêm'}}
        x={10}
        y={20}
      />,
    );
    expect(screen.getByRole('tooltip')).toHaveTextContent('Thêm');
  });
});

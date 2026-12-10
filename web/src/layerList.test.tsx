import {screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import type {LayerSummary} from './api/client';
import {LayerList} from './components/LayerList';
import {renderWithProviders, user} from './testing';

function layers(count: number): LayerSummary[] {
  return Array.from({length: count}, (_, index) => ({
    key: `LOP-${String(index + 1).padStart(2, '0')}`,
    name: `LOP-${String(index + 1).padStart(2, '0')}`,
    objectCount: count - index,
    props: {color: index < 2 ? 'aci:7' : 'aci:1'},
  }));
}

describe('bang layer thu gon (P6-13)', () => {
  it('chi hien 10 layer nhieu object nhat, co dong "Xem tat ca"', async () => {
    const list = layers(12);
    renderWithProviders(
      <LayerList
        layers={list}
        visible={new Set(list.map(layer => layer.key))}
        soloKey={null}
        dark={false}
        onToggle={() => {}}
        onSolo={() => {}}
      />,
    );
    expect(screen.getAllByRole('checkbox')).toHaveLength(10);
    // 12 object -> 1 object: 10 dong dau la LOP-01..LOP-10.
    expect(screen.getByText('LOP-10')).toBeInTheDocument();
    expect(screen.queryByText('LOP-11')).not.toBeInTheDocument();
    const expand = screen.getByRole('button', {name: 'Xem tất cả 12 layer'});
    await user.click(expand);
    expect(screen.getAllByRole('checkbox')).toHaveLength(12);
    expect(screen.getByRole('button', {name: 'Thu gọn danh sách layer'})).toBeInTheDocument();
  });
});

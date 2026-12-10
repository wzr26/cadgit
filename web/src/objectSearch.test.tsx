import {screen, waitFor} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import type {DisplayFeature, LayerSummary} from './api/client';
import {ObjectSearch} from './components/ObjectSearch';
import {buildObjectRows} from './lib/objectList';
import {renderWithProviders, user} from './testing';

function feature(oid: string, layer = 'NHA'): DisplayFeature {
  return {
    type: 'Feature',
    geometry: {type: 'LineString', coordinates: [[0, 0], [1, 1]]},
    properties: {oid, layer, type: 'Line'},
  };
}

const layers: LayerSummary[] = [{key: 'NHA', name: 'Nhà', objectCount: 0, props: {color: 'aci:7'}}];

function renderSearch(oids: string[], onPick: (row: unknown) => void) {
  const rows = buildObjectRows(
    oids.map(oid => feature(oid)),
    layers,
  );
  return renderWithProviders(<ObjectSearch rows={rows} onPick={onPick} />);
}

describe('tìm object theo oid (P6-15)', () => {
  it('chưa đủ 4 ký tự thì không tìm', async () => {
    const onPick = vi.fn();
    renderSearch(['abcd1111-0000', 'abcd2222-0000'], onPick);
    const input = screen.getByLabelText('Tìm object theo oid');
    await user.type(input, 'abc');
    expect(screen.getByText('Nhập ít nhất 4 ký tự.')).toBeInTheDocument();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('một kết quả thì chọn ngay; nhiều kết quả thì liệt kê', async () => {
    const onPick = vi.fn();
    renderSearch(['abcd1111-0000', 'abcd2222-0000', 'abce3333-0000'], onPick);
    const input = screen.getByLabelText('Tìm object theo oid');

    await user.type(input, 'abcd');
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(onPick).not.toHaveBeenCalled();
    await user.click(screen.getByText('abcd2222'));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({oid: 'abcd2222-0000'}));

    onPick.mockClear();
    await user.clear(input);
    await user.type(input, 'abcd1');
    await waitFor(() => {
      expect(onPick).toHaveBeenCalledWith(expect.objectContaining({oid: 'abcd1111-0000'}));
    });
  });

  it('gõ Enter chọn kết quả đầu tiên', async () => {
    const onPick = vi.fn();
    renderSearch(['abcd1111-0000', 'abcd2222-0000'], onPick);
    const input = screen.getByLabelText('Tìm object theo oid');
    await user.type(input, 'abcd{Enter}');
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({oid: 'abcd1111-0000'}));
  });
});

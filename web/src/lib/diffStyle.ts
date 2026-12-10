import {DiffAddedIcon, DiffModifiedIcon, DiffRemovedIcon, DiffRenamedIcon} from '@primer/octicons-react';

/**
 * Kiểu tập diff và cách thể hiện (P6-03, DESIGN_SYSTEM.md §7.3: không chỉ
 * dựa vào màu — mỗi loại có màu + nét + biểu tượng + nhãn chữ).
 *
 * Màu lấy từ thang Primer đã công bố (bản light), gom một chỗ như ngoại lệ
 * palette (giống `aciPalette.ts`): canvas bản đồ cần chuỗi màu cụ thể, không
 * dùng được biến CSS.
 */
export type DiffKind = 'added' | 'removed' | 'modifiedOld' | 'modifiedNew' | 'moved';

export interface DiffKindStyle {
  stroke: string;
  dash?: number[];
  width: number;
  label: string;
  icon: typeof DiffAddedIcon;
}

export const DIFF_STYLE: Record<DiffKind, DiffKindStyle> = {
  added: {stroke: '#1A7F37', width: 3, label: 'Thêm', icon: DiffAddedIcon},
  removed: {stroke: '#CF222E', dash: [6, 4], width: 3, label: 'Xóa', icon: DiffRemovedIcon},
  modifiedOld: {stroke: '#6E7781', dash: [6, 4], width: 2, label: 'Bản cũ', icon: DiffModifiedIcon},
  modifiedNew: {stroke: '#BC4C00', width: 3, label: 'Sửa', icon: DiffModifiedIcon},
  moved: {stroke: '#0969DA', width: 3, label: 'Đổi layer', icon: DiffRenamedIcon},
};

export type ChangeKind = 'add' | 'delete' | 'modify' | 'move';

/** Nhãn + biểu tượng cho một dòng thay đổi (theo `Change.change`). */
export function changePresentation(change: ChangeKind): {label: string; icon: typeof DiffAddedIcon} {
  switch (change) {
    case 'add':
      return {label: DIFF_STYLE.added.label, icon: DIFF_STYLE.added.icon};
    case 'delete':
      return {label: DIFF_STYLE.removed.label, icon: DIFF_STYLE.removed.icon};
    case 'modify':
      return {label: DIFF_STYLE.modifiedNew.label, icon: DIFF_STYLE.modifiedNew.icon};
    case 'move':
      return {label: DIFF_STYLE.moved.label, icon: DIFF_STYLE.moved.icon};
  }
}

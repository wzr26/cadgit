/**
 * `@cadgit/core` — lõi của cadgit.
 *
 * Theo `spec/format.md`: JSON chuẩn hóa, lượng tử hóa số, mã băm, tên và thuộc
 * tính, schema entity, và chuyển đổi entity ↔ blob.
 *
 * Logic Git chỉ có ở đây (phía TypeScript) và ở `CadGit.Core` (phía C#). Server,
 * web và plugin chỉ gọi vào đây.
 */

export * from './errors.js';
export * from './numbers.js';
export * from './canonical.js';
export * from './hash.js';
export * from './names.js';
export * from './entities.js';
export * from './convert.js';
export * from './snapshot.js';
export * from './tree.js';
export * from './treeSchema.js';
export * from './diff.js';
export * from './graph.js';
export * from './merge.js';
export * from './geometry.js';

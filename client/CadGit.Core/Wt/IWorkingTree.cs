using System.Collections.Generic;

namespace CadGit.Core.Wt;

/// <summary>
/// Bản vẽ, trừu tượng hóa AutoCAD (docs/plan/plan.md §6.16).
/// `CadGit.Core` chỉ làm việc qua giao diện này: `JsonWorkingTree` (test, e2e),
/// `DxfWorkingTree` (P4-02), `AcadWorkingTree` (P5).
/// </summary>
public interface IWorkingTree
{
    /// <summary>Đơn vị bản vẽ (`m`, `mm`...), chốt lúc tạo repo (D15).</summary>
    string Units { get; }

    /// <summary>Mọi layer trong bản vẽ, theo KEY.</summary>
    IReadOnlyDictionary<string, LayerInfo> ListLayers();

    /// <summary>Entity trên các layer được theo dõi (layer khác bị bỏ qua hoàn toàn).</summary>
    IReadOnlyList<WtEntity> ListEntities(IReadOnlyCollection<string> trackedLayerKeys);

    /// <summary>Gán `oid` cho một entity (theo handle).</summary>
    void AssignOid(string handle, string oid);

    /// <summary>
    /// Gán nhiều `oid` một lần (P4-04): mỗi lần commit chỉ ghi một lần.
    /// Hành vi giống gọi `AssignOid` từng cái (kể cả khi hai object giống hệt
    /// nhau vẫn nhận hai `oid` khác nhau — `oid` do tầng trên chọn).
    /// </summary>
    void AssignOids(IReadOnlyList<KeyValuePair<string, string>> assignments);

    /// <summary>Áp danh sách thao tác (tạo/sửa/xóa entity và layer).</summary>
    void ApplyOperations(IReadOnlyList<WtOperation> ops);

    /// <summary>Điểm đồng bộ: commit mà bản vẽ đang phản ánh (mô phỏng NOD của DWG).</summary>
    string? ReadSyncCommit();

    /// <summary>Ghi điểm đồng bộ (trong cùng thao tác áp, mô phỏng transaction).</summary>
    void WriteSyncCommit(string? commit);
}

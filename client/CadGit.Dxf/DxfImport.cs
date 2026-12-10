using System.Collections.Generic;

namespace CadGit.Dxf;

/// <summary>Tùy chọn lệnh `import` (P4-04).</summary>
public sealed class DxfImportOptions
{
    /// <summary>Lọc theo tên layer (so theo KEY); null nghĩa là mọi layer.</summary>
    public IReadOnlyList<string>? Layers { get; set; }

    /// <summary>Tách INSERT thành hình học con.</summary>
    public bool ExplodeBlocks { get; set; }
}

/// <summary>Kết quả `DxfWorkingTree.ImportFrom` (P4-04).</summary>
public sealed class DxfImportResult
{
    public int Copied { get; }

    /// <summary>KEY các layer đã chép (sắp xếp).</summary>
    public IReadOnlyList<string> CopiedLayers { get; }

    /// <summary>Số object bị bỏ qua theo từng kiểu DXF.</summary>
    public IReadOnlyDictionary<string, int> SkippedByType { get; }

    public DxfImportResult(int copied, IReadOnlyList<string> copiedLayers, IReadOnlyDictionary<string, int> skippedByType)
    {
        Copied = copied;
        CopiedLayers = copiedLayers;
        SkippedByType = skippedByType;
    }
}

using System;

namespace CadGit.AutoCAD.Mapping
{
    /// <summary>Lỗi chuyển đổi DTO (giá trị ngoài schema, thiếu trường).</summary>
    public sealed class MappingException : Exception
    {
        public MappingException(string message)
            : base(message)
        {
        }
    }
}

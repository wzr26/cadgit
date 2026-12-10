using System;
using Newtonsoft.Json.Linq;

namespace CadGit.Core.Net;

/// <summary>Lỗi API: HTTP status + mã ổn định + thông điệp + chi tiết (spec/protocol.md §10).</summary>
public class CadGitApiException : Exception
{
    /// <summary>Mã HTTP. Bằng 0 khi chưa có phản hồi (mạng, timeout, hủy).</summary>
    public int Status { get; }

    /// <summary>Mã ổn định (`error.code`), hoặc mã phía client khi chưa có phản hồi.</summary>
    public string Code { get; }

    /// <summary>Chi tiết (`error.details`), null khi không có.</summary>
    public JToken? Details { get; }

    public CadGitApiException(int status, string code, string message, JToken? details = null)
        : base(message)
    {
        Status = status;
        Code = code;
        Details = details;
    }
}

/// <summary>
/// `409 non_fast_forward`: ref đã bị người khác cập nhật.
/// `Current` là hash hiện tại của ref (để client biết cần pull), null khi server không gửi.
/// </summary>
public sealed class NonFastForwardException : CadGitApiException
{
    public string? Current { get; }

    public NonFastForwardException(string message, string? current, JToken? details = null)
        : base(409, "non_fast_forward", message, details)
    {
        Current = current;
    }
}

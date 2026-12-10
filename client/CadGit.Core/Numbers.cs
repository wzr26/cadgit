using System;
using System.Collections.Generic;
using System.Globalization;

namespace CadGit.Core;

/// <summary>Hằng số lượng tử hóa (spec/format.md §3).</summary>
public static class Numbers
{
    public const long MaxSafeInteger = 9007199254740991L;
    public const int Q6Scale = 1_000_000;
    public const int Q9Scale = 1_000_000_000;
    public const double TwoPi = 6.283185307179586;
    public const long Q9TwoPi = 6283185307L;

    /// <summary>2^52 — ngưỡng exactness của binary64.</summary>
    private const double ExactLimit = 4503599627370496.0;

    /// <summary>Làm tròn nửa chẵn (spec/format.md §3.1). Không dùng Math.Round mặc định.</summary>
    public static long RoundHalfEven(double v)
    {
        if (double.IsNaN(v) || double.IsInfinity(v))
            throw new CoreException(CoreErrorCode.NumberOutOfRange, "gia tri phai la so huu han", new Dictionary<string, object?> { ["value"] = v.ToString(CultureInfo.InvariantCulture) });

        if (Math.Abs(v) >= ExactLimit)
            throw new CoreException(CoreErrorCode.NumberOutOfRange, "giá trị vượt 2^52, không làm tròn chính xác được", new Dictionary<string, object?> { ["value"] = v.ToString(CultureInfo.InvariantCulture) });

        double f = Math.Floor(v);
        double d = v - f;

        double r;
        if (d < 0.5)
        {
            r = f;
        }
        else if (d > 0.5)
        {
            r = f + 1;
        }
        else
        {
            // d === 0.5: chọn số chẵn.
            r = (f % 2 == 0) ? f : f + 1;
        }

        long result = (long)r;
        if (result == 0) result = 0; // tránh -0
        return result;
    }

    /// <summary>Kiểm tra kết quả trong miền an toàn.</summary>
    private static long CheckInRange(long r, string fn)
    {
        if (Math.Abs(r) > MaxSafeInteger)
            throw new CoreException(CoreErrorCode.NumberOutOfRange, $"ket qua {fn} vuot 2^53 - 1", new Dictionary<string, object?> { ["value"] = r.ToString(CultureInfo.InvariantCulture) });
        return r;
    }

    /// <summary>q6(x) = roundHalfEven(x * 1000000).</summary>
    public static long Q6(double x)
    {
        return CheckInRange(RoundHalfEven(x * Q6Scale), "q6");
    }

    /// <summary>q9(x) = roundHalfEven(x * 1000000000).</summary>
    public static long Q9(double x)
    {
        return CheckInRange(RoundHalfEven(x * Q9Scale), "q9");
    }

    /// <summary>Chuẩn hóa góc radian về [0, 2π) rồi lượng tử hóa (spec/format.md §3.3).</summary>
    public static long Angle(double a)
    {
        if (double.IsNaN(a) || double.IsInfinity(a))
            throw new CoreException(CoreErrorCode.NumberOutOfRange, "gia tri phai la so huu han", new Dictionary<string, object?> { ["value"] = a.ToString(CultureInfo.InvariantCulture) });

        double a1 = a - TwoPi * Math.Floor(a / TwoPi);
        long n = Q9(a1);
        return n >= Q9TwoPi ? 0 : n;
    }

    /// <summary>Lượng tử hóa vector pháp tuyến: [q9(nx), q9(ny), q9(nz)].</summary>
    public static long[] NormalVector(double[] normal)
    {
        if (normal is null || normal.Length != 3)
            throw new CoreException(CoreErrorCode.BadSchema, "vecto phap tuyen phai co dung 3 thanh phan", new Dictionary<string, object?> { ["length"] = normal?.Length ?? 0 });

        return new[] { Q9(normal[0]), Q9(normal[1]), Q9(normal[2]) };
    }
}

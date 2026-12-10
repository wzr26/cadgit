using System;

namespace CadGit.AutoCAD.Mapping
{
    /// <summary>
    /// Toán OCS ↔ WCS thuần (thuật toán trục tùy ý của AutoCAD).
    ///
    /// Với pháp tuyến N: nếu |Nx|,|Ny| &lt; 1/64 thì Ax = Wy×N, ngược lại
    /// Ax = Wz×N; chuẩn hóa Ax. Ay = N×Ax, chuẩn hóa Ay (P5-09: trước đây
    /// không chuẩn hóa, nên trục có độ dài sai khi N không phải trục Z).
    /// WCS = Ox·Ax + Oy·Ay + (Oz+elev)·N.
    /// Normal mặc định (0,0,1) cho đồng nhất (đường nhanh, chính xác).
    /// </summary>
    public static class OcsTransform
    {
        private const double Epsilon = 1.0 / 64.0;

        public static bool IsDefaultNormal(double nx, double ny, double nz) =>
            nx == 0.0 && ny == 0.0 && nz == 1.0;

        /// <summary>OCS (x, y, elevation) → WCS theo pháp tuyến.</summary>
        public static (double X, double Y, double Z) ToWcs(double x, double y, double elevation, double nx, double ny, double nz)
        {
            if (IsDefaultNormal(nx, ny, nz)) return (x, y, elevation);
            var (n, ax, ay) = Frame(nx, ny, nz);
            double z = elevation;
            return (
                x * ax.X + y * ay.X + z * n.X,
                x * ax.Y + y * ay.Y + z * n.Y,
                x * ax.Z + y * ay.Z + z * n.Z);
        }

        /// <summary>WCS → OCS (x, y) + elevation theo pháp tuyến.</summary>
        public static (double X, double Y, double Elevation) ToOcs(double x, double y, double z, double nx, double ny, double nz)
        {
            if (IsDefaultNormal(nx, ny, nz)) return (x, y, z);
            var (n, ax, ay) = Frame(nx, ny, nz);
            // Hệ trục trực chuẩn: tọa độ = tích vô hướng với từng trục.
            return (
                x * ax.X + y * ax.Y + z * ax.Z,
                x * ay.X + y * ay.Y + z * ay.Z,
                x * n.X + y * n.Y + z * n.Z);
        }

        /// <summary>Dựng khung (N, Ax, Ay) đơn vị, trực chuẩn, dùng chung cho hai chiều.</summary>
        private static ((double X, double Y, double Z) N, (double X, double Y, double Z) Ax, (double X, double Y, double Z) Ay) Frame(double nx, double ny, double nz)
        {
            var n = Normalize(nx, ny, nz);
            var seed = Math.Abs(n.X) < Epsilon && Math.Abs(n.Y) < Epsilon ? (0.0, 1.0, 0.0) : (0.0, 0.0, 1.0);
            var ax = Normalize(Cross(seed, n));
            var ay = Normalize(Cross(n, ax));
            return (n, ax, ay);
        }

        private static (double X, double Y, double Z) Normalize(double x, double y, double z)
        {
            double len = Math.Sqrt(x * x + y * y + z * z);
            if (len == 0.0) throw new MappingException("zero normal");
            return (x / len, y / len, z / len);
        }

        private static (double X, double Y, double Z) Normalize((double X, double Y, double Z) v) =>
            Normalize(v.X, v.Y, v.Z);

        private static (double X, double Y, double Z) Cross((double X, double Y, double Z) a, (double X, double Y, double Z) b) =>
            (a.Y * b.Z - a.Z * b.Y, a.Z * b.X - a.X * b.Z, a.X * b.Y - a.Y * b.X);
    }
}

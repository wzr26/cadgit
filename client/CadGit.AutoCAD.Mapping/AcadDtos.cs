using System.Collections.Generic;

namespace CadGit.AutoCAD.Mapping
{
    // DTO thuần cho 10 kiểu entity (số thực bản vẽ, radian cho góc).
    // LWPolyline/Polyline2d dùng OCS + elevation + normal (format §6);
    // các kiểu còn lại dùng WCS. Không tham chiếu AutoCAD.

    public sealed class AcadLine
    {
        public double Sx, Sy, Sz, Ex, Ey, Ez;
    }

    public sealed class AcadPoint
    {
        public double X, Y, Z;
    }

    public sealed class AcadCircle
    {
        public double Cx, Cy, Cz, Radius, Nx, Ny, Nz;
    }

    public sealed class AcadArc
    {
        public double Cx, Cy, Cz, Radius, StartAngle, EndAngle, Nx, Ny, Nz;
    }

    public sealed class AcadEllipse
    {
        public double Cx, Cy, Cz, MaxX, MaxY, MaxZ, RadiusRatio, StartParam, EndParam, Nx, Ny, Nz;
        public bool IsClosed;
    }

    public sealed class AcadLwVertex
    {
        public double X, Y, Bulge, StartWidth, EndWidth;
    }

    public sealed class AcadLwPolyline
    {
        public List<AcadLwVertex> Vertices = new List<AcadLwVertex>();
        public bool Closed;
        public double Elevation, Nx, Ny, Nz;
    }

    public sealed class AcadPline2dVertex
    {
        public double X, Y, Bulge;
    }

    public sealed class AcadPolyline2d
    {
        public List<AcadPline2dVertex> Vertices = new List<AcadPline2dVertex>();
        public bool Closed;
        public double Elevation, Nx, Ny, Nz;
    }

    public sealed class AcadPolyline3d
    {
        public List<double[]> Vertices = new List<double[]>();
        public bool Closed;
    }

    public sealed class AcadText
    {
        public double X, Y, Z, Height, Rotation;
        public string Contents = string.Empty;
        public string Style = string.Empty;
        public double WidthFactor = 1.0, Oblique;
        public int HAlign, VAlign;
        public double Ax, Ay, Az;
        public bool HasAlignPoint, MirrorX, MirrorY;
        public double Nx, Ny, Nz;
    }

    public sealed class AcadMText
    {
        public double X, Y, Z, Width, Height, Rotation;
        public string Contents = string.Empty;
        public string Style = string.Empty;
        public int Attachment = 1;
        public double Nx, Ny, Nz;
    }
}

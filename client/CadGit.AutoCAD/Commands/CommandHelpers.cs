using System;
using System.IO;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.EditorInput;
using Autodesk.AutoCAD.Geometry;

namespace CadGit.AutoCAD.Commands
{
    /// <summary>Dùng chung cho lệnh P5-03: đường dẫn kho, QSAVE, zoom.</summary>
    public static class CommandHelpers
    {
        /// <summary>Đường dẫn kho `.cadgit` của bản vẽ (`&lt;dwg&gt;.cadgit`).</summary>
        public static string RepoDirOf(string dwgPath) => dwgPath + ".cadgit";

        /// <summary>
        /// Bản vẽ đã Save As thành .dwg thật trên đĩa chưa. Loại cả file
        /// autosave/recovery (`.sv$`, `.bak`, `.dws`) — P5-07: clone vào bản
        /// nháp phục hồi làm AutoCAD regen/sập.
        /// </summary>
        public static bool IsSaved(Document doc)
        {
            try
            {
                if (string.IsNullOrEmpty(doc.Name) || !File.Exists(doc.Name)) return false;
                return string.Equals(Path.GetExtension(doc.Name), ".dwg", StringComparison.OrdinalIgnoreCase);
            }
            catch (Exception)
            {
                return false;
            }
        }

        public static void Qsave(Document doc)
        {
            UiThread.AssertOnUiThread("CommandHelpers.Qsave");
            doc.SendStringToExecute("_.QSAVE ", true, false, false);
        }

        /// <summary>Zoom tới khung entity (báo khi lỗi, không làm sập).</summary>
        public static void ZoomToExtents(Document doc, Extents3d extents)
        {
            var ed = doc.Editor;
            try
            {
                Point3d min = extents.MinPoint;
                Point3d max = extents.MaxPoint;
                if (max.X - min.X <= 0.0 || max.Y - min.Y <= 0.0)
                {
                    double pad = 10.0;
                    min = new Point3d(min.X - pad, min.Y - pad, min.Z);
                    max = new Point3d(max.X + pad, max.Y + pad, max.Z);
                }
                using (var view = new ViewTableRecord())
                {
                    view.CenterPoint = new Point2d((min.X + max.X) / 2.0, (min.Y + max.Y) / 2.0);
                    view.Height = (max.Y - min.Y) * 1.2;
                    view.Width = (max.X - min.X) * 1.2;
                    ed.SetCurrentView(view);
                }
            }
            catch (Autodesk.AutoCAD.Runtime.Exception ex)
            {
                ed.WriteMessage("\nKhông zoom được: " + ex.Message + "\n");
            }
        }

        public static bool ModelSpaceIsEmpty(Database db)
        {
            using (var tr = db.TransactionManager.StartTransaction())
            {
                var modelId = SymbolUtilityServices.GetBlockModelSpaceId(db);
                var model = (BlockTableRecord)tr.GetObject(modelId, OpenMode.ForRead);
                bool empty = true;
                foreach (ObjectId id in model)
                {
                    var obj = tr.GetObject(id, OpenMode.ForRead);
                    if (obj is Entity)
                    {
                        empty = false;
                        break;
                    }
                }
                tr.Commit();
                return empty;
            }
        }
    }
}

using System;
using Autodesk.AutoCAD.DatabaseServices;

namespace CadGit.AutoCAD.Wt
{
    /// <summary>
    /// XData `oid` + tên tài nguyên gốc (app `CADGIT`).
    ///
    /// - Mọi ghi XData đều gọi `EnsureRegApp` trước (bẫy: thiếu
    ///   `RegAppTableRecord` thì AutoCAD ném).
    /// - Ghi đè khi gán `oid` mới (quy tắc COPY plan §6.1: entity trùng oid
    ///   không phải gốc sẽ nhận oid mới + XData cũ bị thay).
    /// - Tên linetype/style gốc lưu cạnh `oid` để commit sau không thành
    ///   `modified` giả khi bản vẽ thiếu tài nguyên (plan §6.9).
    /// </summary>
    public static class OidXData
    {
        public const string AppName = "CADGIT";

        public static void EnsureRegApp(Database db, Transaction tr)
        {
            var tableId = db.RegAppTableId;
            var table = (RegAppTable)tr.GetObject(tableId, OpenMode.ForRead);
            if (table.Has(AppName)) return;
            table.UpgradeOpen();
            var record = new RegAppTableRecord { Name = AppName };
            table.Add(record);
            tr.AddNewlyCreatedDBObject(record, true);
        }

        /// <summary>Đọc `oid` (null khi chưa có). Không ném khi thiếu XData.</summary>
        public static string? ReadOid(Entity entity, Transaction tr)
        {
            var values = ReadAppValues(entity, tr);
            if (values == null) return null;
            foreach (var item in values)
            {
                if (item.TypeCode == (int)DxfCode.ExtendedDataAsciiString && item.Value is string s &&
                    IsOid(s))
                    return s;
            }
            return null;
        }

        /// <summary>
        /// Ghi `oid` (ghi đè toàn bộ XData `CADGIT` cũ: COPY trùng oid nhận
        /// oid mới thì XData cũ mất theo).
        /// </summary>
        public static void WriteOid(Entity entity, Transaction tr, string oid)
        {
            if (!IsOid(oid)) throw new ArgumentException("invalid oid", nameof(oid));
            EnsureRegApp(entity.Database, tr);
            entity.UpgradeOpen();
            entity.XData = new ResultBuffer(
                new TypedValue((int)DxfCode.ExtendedDataRegAppName, AppName),
                new TypedValue((int)DxfCode.ExtendedDataAsciiString, oid));
        }

        public static void ClearOid(Entity entity, Transaction tr)
        {
            EnsureRegApp(entity.Database, tr);
            entity.UpgradeOpen();
            entity.XData = null;
        }

        /// <summary>Đọc tên linetype/style gốc đã lưu (null khi không có).</summary>
        public static (string? Linetype, string? Style) ReadResourceNames(Entity entity, Transaction tr)
        {
            string? linetype = null;
            string? style = null;
            var values = ReadAppValues(entity, tr);
            if (values == null) return (null, null);
            foreach (var item in values)
            {
                if (item.TypeCode == (int)DxfCode.ExtendedDataAsciiString && item.Value is string s)
                {
                    if (s.StartsWith("lt:", StringComparison.Ordinal)) linetype = s.Substring(3);
                    else if (s.StartsWith("st:", StringComparison.Ordinal)) style = s.Substring(3);
                }
            }
            return (linetype, style);
        }

        /// <summary>Ghi oid kèm tên gốc (giữ nguyên oid cũ khi trùng).</summary>
        public static void WriteOidWithResources(Entity entity, Transaction tr, string oid, string? linetype, string? style)
        {
            if (!IsOid(oid)) throw new ArgumentException("invalid oid", nameof(oid));
            EnsureRegApp(entity.Database, tr);
            var buffer = new ResultBuffer(
                new TypedValue((int)DxfCode.ExtendedDataRegAppName, AppName),
                new TypedValue((int)DxfCode.ExtendedDataAsciiString, oid));
            if (!string.IsNullOrEmpty(linetype))
                buffer.Add(new TypedValue((int)DxfCode.ExtendedDataAsciiString, "lt:" + linetype));
            if (!string.IsNullOrEmpty(style))
                buffer.Add(new TypedValue((int)DxfCode.ExtendedDataAsciiString, "st:" + style));
            entity.UpgradeOpen();
            entity.XData = buffer;
        }

        /// <summary>Làm sạch khóa DBDictionary (ký tự cấm của AutoCAD).</summary>
        public static string SanitizeKey(string key)
        {
            if (string.IsNullOrEmpty(key)) return "UNKNOWN";
            char[] bad = { '<', '>', '/', '\\', '"', ':', ';', '?', '*', '|', ',', '=' };
            var chars = key.ToCharArray();
            for (int i = 0; i < chars.Length; i++)
            {
                if (Array.IndexOf(bad, chars[i]) >= 0) chars[i] = '_';
            }
            var result = new string(chars);
            return result.Length == 0 ? "UNKNOWN" : result;
        }

        private static TypedValue[]? ReadAppValues(Entity entity, Transaction tr)
        {
            ResultBuffer buffer;
            try
            {
                buffer = entity.GetXDataForApplication(AppName);
            }
            catch (Autodesk.AutoCAD.Runtime.Exception)
            {
                return null;
            }
            if (buffer == null) return null;
            using (buffer)
            {
                return buffer.AsArray();
            }
        }

        private static bool IsOid(string s)
        {
            if (s.Length != 36) return false;
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                bool hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f');
                if (i == 8 || i == 13 || i == 18 || i == 23)
                {
                    if (c != '-') return false;
                }
                else if (!hex) return false;
            }
            // UUID v4: ký tự 14 là '4', ký tự 19 thuộc 8/9/a/b.
            return s[14] == '4' && (s[19] == '8' || s[19] == '9' || s[19] == 'a' || s[19] == 'b');
        }
    }
}

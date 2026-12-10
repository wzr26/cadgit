using System;
using Autodesk.AutoCAD.DatabaseServices;

namespace CadGit.AutoCAD.Wt
{
    /// <summary>
    /// Điểm đồng bộ trong NOD (`CADGIT`: `repoUrl`, `syncCommit`, `branch`).
    ///
    /// Mọi hàm NHẬN `Transaction` hiện hành, không tự mở transaction riêng
    /// (P5-02 bước 4): `AcadWorkingTree` mở một transaction cho cả áp thay
    /// đổi lẫn ghi sync, đúng plan §6.9 (UNDO hoàn tác cả hai cùng lúc).
    /// Khóa làm sạch bằng `OidXData.SanitizeKey`.
    /// </summary>
    public static class SyncPointStore
    {
        public const string DictKey = "CADGIT";

        public static DBDictionary GetOrCreateDict(Database db, Transaction tr)
        {
            var nodId = db.NamedObjectsDictionaryId;
            var nod = (DBDictionary)tr.GetObject(nodId, OpenMode.ForRead);
            if (nod.Contains(DictKey))
                return (DBDictionary)tr.GetObject(nod.GetAt(DictKey), OpenMode.ForRead);
            nod.UpgradeOpen();
            var dict = new DBDictionary();
            nod.SetAt(DictKey, dict);
            tr.AddNewlyCreatedDBObject(dict, true);
            return dict;
        }

        public static void Write(Database db, Transaction tr, string repoUrl, string? syncCommit, string branch)
        {
            var dict = GetOrCreateDict(db, tr);
            var key = OidXData.SanitizeKey("sync");
            var record = new Xrecord();
            var data = new ResultBuffer(
                new TypedValue((int)DxfCode.ExtendedDataAsciiString, "repoUrl=" + repoUrl),
                new TypedValue((int)DxfCode.ExtendedDataAsciiString, "syncCommit=" + (syncCommit ?? string.Empty)),
                new TypedValue((int)DxfCode.ExtendedDataAsciiString, "branch=" + branch));
            record.Data = data;
            if (dict.Contains(key))
            {
                var oldId = dict.GetAt(key);
                var old = (Xrecord)tr.GetObject(oldId, OpenMode.ForWrite);
                old.Data = data;
                record.Dispose();
            }
            else
            {
                dict.UpgradeOpen();
                dict.SetAt(key, record);
                tr.AddNewlyCreatedDBObject(record, true);
            }
        }

        public static (string RepoUrl, string? SyncCommit, string Branch)? Read(Database db, Transaction tr)
        {
            var nodId = db.NamedObjectsDictionaryId;
            var nod = (DBDictionary)tr.GetObject(nodId, OpenMode.ForRead);
            if (!nod.Contains(DictKey)) return null;
            var dict = (DBDictionary)tr.GetObject(nod.GetAt(DictKey), OpenMode.ForRead);
            var key = OidXData.SanitizeKey("sync");
            if (!dict.Contains(key)) return null;
            var record = (Xrecord)tr.GetObject(dict.GetAt(key), OpenMode.ForRead);
            string repoUrl = string.Empty;
            string? syncCommit = null;
            string branch = string.Empty;
            foreach (var item in record.Data.AsArray())
            {
                if (item.Value is string s)
                {
                    if (s.StartsWith("repoUrl=", StringComparison.Ordinal)) repoUrl = s.Substring(8);
                    else if (s.StartsWith("syncCommit=", StringComparison.Ordinal))
                        syncCommit = s.Substring(11).Length == 0 ? null : s.Substring(11);
                    else if (s.StartsWith("branch=", StringComparison.Ordinal)) branch = s.Substring(7);
                }
            }
            return (repoUrl, syncCommit, branch);
        }
    }
}

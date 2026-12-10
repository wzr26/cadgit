using System;
using System.Collections.Generic;
using System.Linq;
using Autodesk.AutoCAD.ApplicationServices;
using Autodesk.AutoCAD.DatabaseServices;
using CadGit.Core;
using CadGit.Core.Wt;
using CadGit.AutoCAD.Mapping;
using Newtonsoft.Json.Linq;

namespace CadGit.AutoCAD.Wt
{
    /// <summary>
    /// `IWorkingTree` trên bản vẽ AutoCAD thật (plan §6.16).
    ///
    /// - Mọi đọc mở `ForRead`; mọi ghi mở `ForWrite` trong transaction do
    ///   chính các hàm này mở (caller giữ `DocumentLock`).
    /// - `ApplyOperations` áp TẤT CẢ trong MỘT transaction rồi commit;
    ///   `WriteSyncCommit` ghi NOD trong transaction riêng ngay sau đó, cùng
    ///   lệnh gọi nên cùng nhóm UNDO (lệch khỏi chữ "cùng transaction" của
    ///   plan §6.9 vì `IWorkingTree` không truyền transaction qua hai cuộc
    ///   gọi — xem báo cáo P5-02).
    /// - Kiểu ngoài 10 kiểu format §6 → `Unsupported=true` (không version).
    /// - COPY trùng `oid`: `FindDuplicateOids` liệt kê để tầng trên xử lý
    ///   theo plan §6.1 (handle khớp index giữ oid, còn lại oid mới).
    /// </summary>
    public sealed class AcadWorkingTree : IWorkingTree
    {
        private readonly Database _db;

        public AcadWorkingTree(Database db)
        {
            _db = db ?? throw new ArgumentNullException(nameof(db));
        }

        public string Units
        {
            get
            {
                using (var tr = _db.TransactionManager.StartTransaction())
                {
                    string units = UnitsMap.ToUnitsString(_db.Insunits);
                    tr.Commit();
                    return units;
                }
            }
        }

        public IReadOnlyDictionary<string, LayerInfo> ListLayers()
        {
            var result = new Dictionary<string, LayerInfo>();
            using (var tr = _db.TransactionManager.StartTransaction())
            {
                var table = (LayerTable)tr.GetObject(_db.LayerTableId, OpenMode.ForRead);
                foreach (ObjectId id in table)
                {
                    var record = (LayerTableRecord)tr.GetObject(id, OpenMode.ForRead);
                    string key = PropMapping.LayerKey(record.Name);
                    result[key] = new LayerInfo(record.Name, ReadLayerProps(record, tr));
                }
                tr.Commit();
            }
            return result;
        }

        public IReadOnlyList<WtEntity> ListEntities(IReadOnlyCollection<string> trackedLayerKeys)
        {
            var tracked = new HashSet<string>(trackedLayerKeys);
            var result = new List<WtEntity>();
            using (var tr = _db.TransactionManager.StartTransaction())
            {
                var modelId = SymbolUtilityServices.GetBlockModelSpaceId(_db);
                var model = (BlockTableRecord)tr.GetObject(modelId, OpenMode.ForRead);
                foreach (ObjectId id in model)
                {
                    var obj = tr.GetObject(id, OpenMode.ForRead);
                    if (!(obj is Entity entity)) continue;
                    string layerName = AcadReader.LayerNameOf(entity, tr);
                    string layerKey = PropMapping.LayerKey(layerName);
                    if (!tracked.Contains(layerKey)) continue;
                    ReadEntity read;
                    try
                    {
                        read = AcadReader.Read(entity, tr);
                    }
                    catch (Exception ex) when (ex is Autodesk.AutoCAD.Runtime.Exception || ex is MappingException)
                    {
                        // Entity lỗi đọc: bỏ qua, không làm sập lần quét.
                        CadGitLog.Warn("skipping entity after read error " + id.Handle + ": " + ex.Message);
                        continue;
                    }
                    result.Add(new WtEntity(
                        read.Handle, read.LayerKey, read.Oid, read.Type,
                        read.Geom, read.Props, read.Unsupported));
                }
                tr.Commit();
            }
            return result;
        }

        public void AssignOid(string handle, string oid)
        {
            AssignOids(new[] { new KeyValuePair<string, string>(handle, oid) });
        }

        /// <summary>Gán nhiều `oid` trong cùng một transaction (P4-04).</summary>
        public void AssignOids(IReadOnlyList<KeyValuePair<string, string>> assignments)
        {
            using (var tr = _db.TransactionManager.StartTransaction())
            {
                foreach (var pair in assignments)
                {
                    var id = _db.GetObjectId(false, new Handle(Convert.ToInt64(pair.Key, 16)), 0);
                    var entity = (Entity)tr.GetObject(id, OpenMode.ForRead);
                    OidXData.WriteOid(entity, tr, pair.Value);
                }
                tr.Commit();
            }
        }

        public void ApplyOperations(IReadOnlyList<WtOperation> ops)
        {
            UiThread.AssertOnUiThread("AcadWorkingTree.ApplyOperations");
            using (var tr = _db.TransactionManager.StartTransaction())
            {
                var modelId = SymbolUtilityServices.GetBlockModelSpaceId(_db);
                var model = (BlockTableRecord)tr.GetObject(modelId, OpenMode.ForWrite);
                foreach (var op in ops)
                    ApplyOne(model, tr, op);
                tr.Commit();
            }
        }

        public string? ReadSyncCommit()
        {
            using (var tr = _db.TransactionManager.StartTransaction())
            {
                var read = SyncPointStore.Read(_db, tr);
                tr.Commit();
                return read?.SyncCommit;
            }
        }

        public void WriteSyncCommit(string? commit)
        {
            UiThread.AssertOnUiThread("AcadWorkingTree.WriteSyncCommit");
            using (var tr = _db.TransactionManager.StartTransaction())
            {
                var current = SyncPointStore.Read(_db, tr);
                SyncPointStore.Write(_db, tr,
                    current?.RepoUrl ?? string.Empty, commit, current?.Branch ?? string.Empty);
                tr.Commit();
            }
        }

        /// <summary>Nhóm handle theo `oid` (nhóm &gt;1 là COPY trùng, plan §6.1).</summary>
        public IReadOnlyList<IReadOnlyList<string>> FindDuplicateOids(IReadOnlyCollection<string> trackedLayerKeys)
        {
            var byOid = new Dictionary<string, List<string>>();
            using (var tr = _db.TransactionManager.StartTransaction())
            {
                var modelId = SymbolUtilityServices.GetBlockModelSpaceId(_db);
                var model = (BlockTableRecord)tr.GetObject(modelId, OpenMode.ForRead);
                foreach (ObjectId id in model)
                {
                    var obj = tr.GetObject(id, OpenMode.ForRead);
                    if (!(obj is Entity entity)) continue;
                    string layerKey = PropMapping.LayerKey(AcadReader.LayerNameOf(entity, tr));
                    if (!trackedLayerKeys.Contains(layerKey)) continue;
                    string? oid = OidXData.ReadOid(entity, tr);
                    if (oid == null) continue;
                    if (!byOid.TryGetValue(oid, out var list))
                    {
                        list = new List<string>();
                        byOid[oid] = list;
                    }
                    list.Add(entity.Handle.ToString());
                }
                tr.Commit();
            }
            var result = new List<IReadOnlyList<string>>();
            foreach (var list in byOid.Values)
            {
                if (list.Count > 1)
                {
                    list.Sort(StringComparer.Ordinal);
                    result.Add(list);
                }
            }
            return result;
        }

        // ---------------------------------------------------------------- nội bộ

        private static LayerProps ReadLayerProps(LayerTableRecord record, Transaction tr)
        {
            string color = record.Color.IsByColor
                ? PropMapping.ColorFromRgb(record.Color.Red, record.Color.Green, record.Color.Blue)
                : PropMapping.ColorFromAci(record.Color.ColorIndex);
            string linetype;
            if (record.LinetypeObjectId.IsNull)
            {
                linetype = "continuous";
            }
            else
            {
                var lt = (LinetypeTableRecord)tr.GetObject(record.LinetypeObjectId, OpenMode.ForRead);
                linetype = PropMapping.FoldName(lt.Name);
            }
            string lineweight = PropMapping.LineweightFromHundredths((int)record.LineWeight);
            return new LayerProps(color, linetype, lineweight, null);
        }

        private void ApplyOne(BlockTableRecord model, Transaction tr, WtOperation op)
        {
            switch (op.Kind)
            {
                case WtOperationKind.CreateLayer:
                    CreateOrUpdateLayer(tr, op.Key!, op.Info!, false);
                    break;
                case WtOperationKind.UpdateLayerProps:
                    CreateOrUpdateLayer(tr, op.Key!, op.Info!, true);
                    break;
                case WtOperationKind.Create:
                    CreateEntity(model, tr, op);
                    break;
                case WtOperationKind.Update:
                    UpdateEntity(model, tr, op);
                    break;
                case WtOperationKind.ChangeLayer:
                    MoveToLayer(tr, op);
                    break;
                case WtOperationKind.Delete:
                    DeleteEntity(tr, op);
                    break;
                default:
                    throw new MappingException("unknown operation kind: " + op.Kind);
            }
        }

        private void CreateOrUpdateLayer(Transaction tr, string key, LayerInfo info, bool updateOnly)
        {
            var table = (LayerTable)tr.GetObject(_db.LayerTableId, OpenMode.ForRead);
            LayerTableRecord record;
            if (table.Has(info.Name))
            {
                var id = table[info.Name];
                record = (LayerTableRecord)tr.GetObject(id, OpenMode.ForWrite);
            }
            else
            {
                if (updateOnly) return;
                table.UpgradeOpen();
                record = new LayerTableRecord { Name = info.Name };
                var id = table.Add(record);
                tr.AddNewlyCreatedDBObject(record, true);
                record = (LayerTableRecord)tr.GetObject(id, OpenMode.ForWrite);
            }
            if (info.Props.Color.StartsWith("aci:", StringComparison.Ordinal))
            {
                int aci = PropMapping.ColorToAci(info.Props.Color) ?? 7;
                record.Color = Autodesk.AutoCAD.Colors.Color.FromColorIndex(
                    Autodesk.AutoCAD.Colors.ColorMethod.ByAci, (short)aci);
            }
            else
            {
                var (r, g, b) = PropMapping.ColorToRgb(info.Props.Color);
                record.Color = Autodesk.AutoCAD.Colors.Color.FromRgb((byte)r, (byte)g, (byte)b);
            }
            if (info.Props.Linetype != "continuous")
                record.LinetypeObjectId = AcadWriter.ResolveLinetype(_db, tr, info.Props.Linetype, out _);
            record.LineWeight = (LineWeight)PropMapping.LineweightToHundredths(info.Props.Lineweight);
        }

        private void CreateEntity(BlockTableRecord model, Transaction tr, WtOperation op)
        {
            var layerId = RequireLayer(tr, op.Layer!);
            var entity = AcadWriter.Create(op.Type!, (JObject)op.Geom!, op.Props ?? new JObject(), _db, tr, layerId);
            var id = model.AppendEntity(entity);
            tr.AddNewlyCreatedDBObject(entity, true);
            if (!string.IsNullOrEmpty(op.Oid))
            {
                var created = (Entity)tr.GetObject(id, OpenMode.ForRead);
                OidXData.WriteOid(created, tr, op.Oid!);
            }
        }

        private void UpdateEntity(BlockTableRecord model, Transaction tr, WtOperation op)
        {
            var id = _db.GetObjectId(false, new Handle(Convert.ToInt64(op.Handle!, 16)), 0);
            var entity = (Entity)tr.GetObject(id, OpenMode.ForWrite);
            bool sameType = AcadWriter.UpdateInPlace(entity, op.Type!, (JObject)op.Geom!, op.Props ?? new JObject(), _db, tr);
            if (!sameType)
            {
                var layerId = RequireLayer(tr, op.Layer!);
                entity.Erase();
                var created = AcadWriter.Create(op.Type!, (JObject)op.Geom!, op.Props ?? new JObject(), _db, tr, layerId);
                var newId = model.AppendEntity(created);
                tr.AddNewlyCreatedDBObject(created, true);
                if (!string.IsNullOrEmpty(op.Oid))
                {
                    var obj = (Entity)tr.GetObject(newId, OpenMode.ForRead);
                    OidXData.WriteOid(obj, tr, op.Oid!);
                }
            }
            else if (!string.IsNullOrEmpty(op.Oid))
            {
                OidXData.WriteOid(entity, tr, op.Oid!);
            }
        }

        private void MoveToLayer(Transaction tr, WtOperation op)
        {
            var id = _db.GetObjectId(false, new Handle(Convert.ToInt64(op.Handle!, 16)), 0);
            var entity = (Entity)tr.GetObject(id, OpenMode.ForWrite);
            entity.LayerId = RequireLayer(tr, op.Layer!);
            if (!string.IsNullOrEmpty(op.Oid)) OidXData.WriteOid(entity, tr, op.Oid!);
        }

        private void DeleteEntity(Transaction tr, WtOperation op)
        {
            ObjectId id;
            if (!string.IsNullOrEmpty(op.Handle))
            {
                id = _db.GetObjectId(false, new Handle(Convert.ToInt64(op.Handle!, 16)), 0);
            }
            else
            {
                // Xóa theo oid (dự phòng khi mất handle).
                id = ObjectId.Null;
                var modelId = SymbolUtilityServices.GetBlockModelSpaceId(_db);
                var model = (BlockTableRecord)tr.GetObject(modelId, OpenMode.ForRead);
                foreach (ObjectId candidate in model)
                {
                    var obj = tr.GetObject(candidate, OpenMode.ForRead);
                    if (obj is Entity entity && OidXData.ReadOid(entity, tr) == op.Oid)
                    {
                        id = candidate;
                        break;
                    }
                }
                if (id.IsNull) return;
            }
            var target = (Entity)tr.GetObject(id, OpenMode.ForWrite);
            target.Erase();
        }

        private ObjectId RequireLayer(Transaction tr, string layerName)
        {
            var table = (LayerTable)tr.GetObject(_db.LayerTableId, OpenMode.ForRead);
            if (table.Has(layerName)) return table[layerName];
            table.UpgradeOpen();
            var record = new LayerTableRecord { Name = layerName };
            var id = table.Add(record);
            tr.AddNewlyCreatedDBObject(record, true);
            return id;
        }
    }
}

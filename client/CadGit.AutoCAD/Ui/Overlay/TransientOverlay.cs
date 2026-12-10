using System;
using System.Collections.Generic;
using Autodesk.AutoCAD.DatabaseServices;
using Autodesk.AutoCAD.Geometry;
using Autodesk.AutoCAD.GraphicsInterface;
using CadGit.AutoCAD.Mapping;

namespace CadGit.AutoCAD.Ui.Overlay
{
    /// <summary>
    /// Tô màu tạm bằng `TransientManager` (không để lại rác trong bản vẽ):
    /// - Entity còn trong bản vẽ: chế độ `Highlight` (sáng theo chọn).
    /// - Bóng entity đã xóa (geom từ blob HEAD): entity trong bộ nhớ (KHÔNG
    ///   append vào DB) vẽ chế độ `DirectShortTerm` với màu ACI của loại
    ///   (`StatusPresentation`: thêm 3, sửa 30, xóa 1, xung đột 200).
    ///
    /// `Clear()` khi đóng palette, làm mới hoặc đổi bản vẽ. Mọi thao tác vẽ
    /// gọi từ luồng UI trong document lock (caller đảm bảo).
    /// </summary>
    public sealed class TransientOverlay : IDisposable
    {
        private const int AllViewports = 128;

        private readonly List<Drawable> _drawn = new List<Drawable>();
        private readonly List<DBObject> _owned = new List<DBObject>();
        private bool _disposed;

        public void Highlight(Entity entity)
        {
            if (_disposed) return;
            TransientManager.CurrentTransientManager.AddTransient(
                entity, TransientDrawingMode.Highlight, AllViewports, new IntegerCollection());
            _drawn.Add(entity);
        }

        public void Ghost(Entity ghost, int aci)
        {
            if (_disposed) return;
            if (ghost is Entity entity)
                entity.ColorIndex = (short)aci;
            TransientManager.CurrentTransientManager.AddTransient(
                ghost, TransientDrawingMode.DirectShortTerm, AllViewports, new IntegerCollection());
            _drawn.Add(ghost);
            if (ghost is DBObject obj) _owned.Add(obj);
        }

        public void Clear()
        {
            if (_disposed) return;
            var manager = TransientManager.CurrentTransientManager;
            foreach (var drawable in _drawn)
            {
                try
                {
                    manager.EraseTransient(drawable, new IntegerCollection());
                }
                catch (Autodesk.AutoCAD.Runtime.Exception)
                {
                }
            }
            _drawn.Clear();
            foreach (var obj in _owned)
            {
                try
                {
                    obj.Dispose();
                }
                catch (Autodesk.AutoCAD.Runtime.Exception)
                {
                }
            }
            _owned.Clear();
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            Clear();
        }
    }
}

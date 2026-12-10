using System;
using System.Collections.Generic;
using Autodesk.AutoCAD.ApplicationServices;
using CadGit.AutoCAD.Ui.Overlay;

namespace CadGit.AutoCAD.Ui
{
    /// <summary>Trạng thái giao diện khóa theo từng bản vẽ (bẫy P5-05).</summary>
    public sealed class DocUi : IDisposable
    {
        public StatusPalette? Status;
        public TransientOverlay StatusOverlay = new TransientOverlay();
        public DiffPalette? Diff;
        public TransientOverlay DiffOverlay = new TransientOverlay();
        public LogPalette? Log;
        public TransientOverlay LogOverlay = new TransientOverlay();

        public void Dispose()
        {
            if (Status != null) { Status.Dispose(); Status = null; }
            if (Diff != null) { Diff.Dispose(); Diff = null; }
            if (Log != null) { Log.Dispose(); Log = null; }
            StatusOverlay.Dispose();
            DiffOverlay.Dispose();
            LogOverlay.Dispose();
        }
    }

    /// <summary>
    /// Sổ `DocUi` theo `Document`, dọn khi đóng bản vẽ (gọi từ `SyncGuard`).
    /// Mọi palette/tô màu của lệnh đều qua đây, không biến tĩnh toàn cục.
    /// </summary>
    public static class DocUiRegistry
    {
        private static readonly Dictionary<Document, DocUi> Map = new Dictionary<Document, DocUi>();

        public static DocUi Get(Document doc)
        {
            lock (Map)
            {
                // Quét dọn bản vẽ đã đóng (không có sự kiện đóng tin cậy).
                var dead = new List<Document>();
                foreach (var key in Map.Keys)
                {
                    bool gone = false;
                    try
                    {
                        gone = key.IsDisposed;
                    }
                    catch (System.Exception)
                    {
                        gone = true;
                    }
                    if (gone) dead.Add(key);
                }
                foreach (var key in dead)
                {
                    Map[key].Dispose();
                    Map.Remove(key);
                }
                if (!Map.TryGetValue(doc, out DocUi? ui) || ui == null)
                {
                    ui = new DocUi();
                    Map[doc] = ui;
                }
                return ui;
            }
        }

        public static void Release(Document doc)
        {
            lock (Map)
            {
                if (Map.TryGetValue(doc, out DocUi? ui) && ui != null)
                {
                    ui.Dispose();
                    Map.Remove(doc);
                }
            }
        }
    }
}

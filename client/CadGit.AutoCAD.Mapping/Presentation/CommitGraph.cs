using System.Collections.Generic;

namespace CadGit.AutoCAD.Mapping.Presentation
{
    /// <summary>
    /// Đồ thị nhánh đơn giản cho palette CG_LOG: gán làn theo thứ tự commit
    /// (con trước cha), cha thứ nhất nối làn, cha khác mở làn mới.
    /// Cùng quy tắc với `layoutGraph` phía web (bản rút gọn: chỉ làn).
    /// </summary>
    public static class CommitGraph
    {
        public static Dictionary<string, int> AssignLanes(IReadOnlyList<(string Hash, string[] Parents)> commits)
        {
            var lanes = new Dictionary<string, int>();
            var active = new List<string?>();
            foreach (var commit in commits)
            {
                int lane = active.IndexOf(commit.Hash);
                if (lane < 0)
                {
                    lane = active.IndexOf(null);
                    if (lane < 0)
                    {
                        lane = active.Count;
                        active.Add(null);
                    }
                }
                lanes[commit.Hash] = lane;
                active[lane] = null;
                for (int i = 0; i < commit.Parents.Length; i++)
                {
                    string parent = commit.Parents[i];
                    if (active.Contains(parent)) continue;
                    if (i == 0)
                    {
                        active[lane] = parent;
                    }
                    else
                    {
                        int free = active.IndexOf(null);
                        if (free < 0)
                        {
                            free = active.Count;
                            active.Add(null);
                        }
                        active[free] = parent;
                    }
                }
            }
            return lanes;
        }

        public static int MaxLane(Dictionary<string, int> lanes)
        {
            int max = -1;
            foreach (var lane in lanes.Values)
            {
                if (lane > max) max = lane;
            }
            return max;
        }
    }
}

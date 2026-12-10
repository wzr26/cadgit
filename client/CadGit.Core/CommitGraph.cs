using System;
using System.Collections.Generic;

namespace CadGit.Core;

/// <summary>
/// Đồ thị commit: tổ tiên, generation, merge base (spec/protocol.md §6.7 và §9).
///
/// generation(c) = 0 nếu c không có cha, ngược lại 1 + max(generation(p)).
/// mergeBase(a, b) chọn trong tập tổ tiên chung phần tử có generation lớn nhất;
/// hòa thì chọn hash nhỏ nhất theo thứ tự byte. Không có tổ tiên chung thì null.
/// </summary>
public static class CommitGraph
{
    /// <summary>
    /// `generation` của một commit. Duyệt bằng stack (không đệ quy).
    /// </summary>
    public static int Generation(string commit, Func<string, IReadOnlyList<string>> parents)
    {
        var memo = new Dictionary<string, int>();
        var state = new Dictionary<string, bool>(); // true = done, false = visiting
        var stack = new List<string> { commit };

        while (stack.Count > 0)
        {
            var hash = stack[stack.Count - 1];

            if (state.TryGetValue(hash, out var done) && done)
            {
                stack.RemoveAt(stack.Count - 1);
                continue;
            }

            var parentList = parents(hash);
            string? pending = null;
            foreach (var parent in parentList)
            {
                if (!state.TryGetValue(parent, out var parentDone) || !parentDone)
                {
                    pending = parent;
                    break;
                }
            }

            if (pending == null)
            {
                int best = 0;
                foreach (var parent in parentList)
                {
                    memo.TryGetValue(parent, out var parentGeneration);
                    if (parentGeneration + 1 > best) best = parentGeneration + 1;
                }
                memo[hash] = best;
                state[hash] = true;
                stack.RemoveAt(stack.Count - 1);
                continue;
            }

            state[hash] = false;
            foreach (var parent in parentList)
            {
                if (!state.ContainsKey(parent)) stack.Add(parent);
            }
        }

        memo.TryGetValue(commit, out var result);
        return result;
    }

    /// <summary>`a` có là tổ tiên của `b` không (spec/protocol.md §9).</summary>
    public static bool IsAncestor(string a, string b, Func<string, IReadOnlyList<string>> parents)
    {
        if (a == b) return true;

        var generationA = Generation(a, parents);
        var seen = new HashSet<string>();
        var stack = new List<string> { b };

        while (stack.Count > 0)
        {
            var hash = stack[stack.Count - 1];
            stack.RemoveAt(stack.Count - 1);
            if (hash == a) return true;
            if (!seen.Add(hash)) continue;
            if (Generation(hash, parents) < generationA) continue;
            foreach (var parent in parents(hash)) stack.Add(parent);
        }

        return false;
    }

    /// <summary>Tập mọi tổ tiên của một commit, kể cả chính nó.</summary>
    public static HashSet<string> Ancestors(string commit, Func<string, IReadOnlyList<string>> parents)
    {
        var result = new HashSet<string>();
        var stack = new List<string> { commit };

        while (stack.Count > 0)
        {
            var hash = stack[stack.Count - 1];
            stack.RemoveAt(stack.Count - 1);
            if (!result.Add(hash)) continue;
            foreach (var parent in parents(hash)) stack.Add(parent);
        }

        return result;
    }

    /// <summary>
    /// Tổ tiên chung gần nhất của `a` và `b` (spec/protocol.md §6.7).
    /// Không có tổ tiên chung thì null (dùng snapshot rỗng làm base).
    /// </summary>
    public static string? MergeBase(string a, string b, Func<string, IReadOnlyList<string>> parents)
    {
        var ancestorsA = Ancestors(a, parents);
        var ancestorsB = Ancestors(b, parents);

        string? best = null;
        int bestGeneration = -1;

        foreach (var hash in ancestorsA)
        {
            if (!ancestorsB.Contains(hash)) continue;
            var candidate = Generation(hash, parents);
            if (candidate > bestGeneration ||
                (candidate == bestGeneration && best != null && Names.CompareCodePoints(hash, best) < 0))
            {
                best = hash;
                bestGeneration = candidate;
            }
        }

        return best;
    }
}

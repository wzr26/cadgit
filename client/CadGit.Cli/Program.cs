using System;
using System.Text;

namespace CadGit.Cli;

/// <summary>Điểm vào `cadgit` CLI.</summary>
public static class Program
{
    public static int Main(string[] args)
    {
        // Windows PowerShell 5.1 và cmd mặc định dùng code page cũ; ép UTF-8 để
        // thông báo tiếng Việt có dấu hiện đúng. Không có console (output bị
        // chuyển hướng) thì bỏ qua, không làm sập CLI.
        try
        {
            Console.OutputEncoding = new UTF8Encoding(false);
        }
        catch (Exception ex) when (ex is System.IO.IOException || ex is System.Security.SecurityException)
        {
        }
        return CliApp.Run(args, Console.Out, Console.Error);
    }
}

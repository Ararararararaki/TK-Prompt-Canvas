// Windows portable update helper. Runs from a staging directory on the same volume.
using System;
using System.IO;
using System.Diagnostics;
using System.IO.Compression;
using System.Linq;
using System.Collections.Generic;
using System.Threading;
using System.Windows.Forms;

internal static class CanvasUpdate {
    static readonly string work = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
    static readonly string root = Path.GetDirectoryName(work);
    static readonly string next = Path.Combine(work, "next");
    static readonly string backup = Path.Combine(work, "previous");
    const string exe = "TK Prompt Canvas.exe";

    static void Validate(string dir) {
        if (!File.Exists(Path.Combine(dir, exe)) ||
            !File.Exists(Path.Combine(dir, "resources", "app.asar")) ||
            !Directory.Exists(Path.Combine(dir, "locales")))
            throw new IOException("程序目录不完整。");
    }

    static void Extract() {
        Directory.CreateDirectory(next);
        using (var zip = ZipFile.OpenRead(Path.Combine(work, "package.zip"))) {
            long remaining = 2147483648L;
            foreach (var item in zip.Entries) {
                var name = item.FullName.Replace('/', '\\');
                if (name.Contains(":") || Path.IsPathRooted(name) ||
                    name.Split('\\').Any(p => p == ".." || p.EndsWith(" ") || p.EndsWith(".")) ||
                    (remaining -= item.Length) < 0)
                    throw new InvalidDataException();
                var dest = Path.GetFullPath(Path.Combine(next, name));
                if (!dest.StartsWith(next + "\\", StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException();
                if (name.EndsWith("\\")) Directory.CreateDirectory(dest);
                else {
                    Directory.CreateDirectory(Path.GetDirectoryName(dest));
                    item.ExtractToFile(dest);
                }
            }
        }
        Validate(next);
        if (Directory.GetDirectories(next).Any(d => Path.GetFileName(d) != "resources" &&
                                                  Path.GetFileName(d) != "locales"))
            throw new IOException("不支持此安装包结构。");
    }

    static void Move(string from, string to) {
        for (int i = 0; ; i++) {
            try {
                if (Directory.Exists(from)) Directory.Move(from, to);
                else File.Move(from, to);
                return;
            } catch (IOException) {
                if (i >= 25) throw;
                Thread.Sleep(200);
            }
        }
    }

    static void Start() {
        var start = new ProcessStartInfo(Path.Combine(root, exe)) {
            WorkingDirectory = root, UseShellExecute = false,
            Arguments = Environment.GetEnvironmentVariable("TK_UPDATE_TEST") == "1" ? "--tk-e2e" : ""
        };
        start.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
        using (var child = Process.Start(start)) {
            if (child == null || (child.WaitForExit(3000) && child.ExitCode != 0))
                throw new IOException("新版启动失败。");
        }
    }

    static void Install() {
        Validate(next);
        Directory.CreateDirectory(backup);
        var undo = new Stack<Action>();
        try {
            foreach (var source in Directory.GetFileSystemEntries(next)) {
                var name = Path.GetFileName(source);
                var target = Path.Combine(root, name);
                var old = Path.Combine(backup, name);
                if (Directory.Exists(target) || File.Exists(target)) {
                    Move(target, old);
                    undo.Push(() => Move(old, target));
                }
                Move(source, target);
                undo.Push(() => Move(target, source));
            }
            Validate(root);
            Start();
        } catch {
            while (undo.Count > 0) undo.Pop()();
            Start();
            throw;
        }
    }

    static int Main(string[] args) {
        if (!Path.GetFileName(work).StartsWith("TK-Update-") || args.Length != 1) return 1;
        try {
            Validate(root);
            if (args[0] == "extract") Extract();
            else {
                int pid = int.Parse(args[0]);
                try {
                    using (var app = Process.GetProcessById(pid))
                        if (!app.WaitForExit(90000)) throw new IOException("旧版尚未退出。");
                } catch (ArgumentException) { /* Already closed. */ }
                Install();
            }
            return 0;
        } catch (Exception e) {
            File.WriteAllText(Path.Combine(work, "update-error.txt"), e.Message);
            if (args[0] != "extract" && Environment.GetEnvironmentVariable("TK_UPDATE_TEST") != "1")
                MessageBox.Show("更新未完成，请检查目录权限及文件占用。\n" + e.Message +
                                "\n旧文件备份位置：" + backup, "TK Prompt Canvas");
            return 1;
        }
    }
}

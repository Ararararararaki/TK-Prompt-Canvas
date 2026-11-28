// Copyright (c) TK Prompt Canvas contributors. MIT license.
// A GUI bootstrapper: no PowerShell, Node installation or policy changes.
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;
using System.Windows.Forms;

[DataContract]
internal sealed class ReleaseManifest
{
    [DataMember(Name = "executable", IsRequired = true)]
    public string Executable { get; set; }
}

internal static class Program
{
    // Windows command-line quoting, including trailing slashes and literal quotes.
    private static string Quote(string value)
    {
        var result = new StringBuilder("\"");
        int slashes = 0;
        foreach (char item in value)
        {
            if (item == '\\') { slashes++; continue; }
            if (item == '"') result.Append('\\', slashes * 2 + 1);
            else result.Append('\\', slashes);
            result.Append(item);
            slashes = 0;
        }
        return result.Append('\\', slashes * 2).Append('"').ToString();
    }

    [STAThread]
    private static int Main(string[] args)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        try
        {
            string release = Path.GetFullPath(Path.Combine(root, "release"));
            string manifestFile = Path.Combine(release, "latest.json");
            if (!File.Exists(manifestFile))
                throw new FileNotFoundException("找不到发布清单，请保留完整项目目录。", manifestFile);
            if (new FileInfo(manifestFile).Length > 32768)
                throw new InvalidDataException("发布清单大小异常。");
            ReleaseManifest manifest;
            using (var stream = File.OpenRead(manifestFile))
                manifest = (ReleaseManifest)new DataContractJsonSerializer(typeof(ReleaseManifest)).ReadObject(stream);
            if (manifest == null || String.IsNullOrWhiteSpace(manifest.Executable))
                throw new InvalidDataException("发布清单缺少应用路径。");
            string executable = Path.GetFullPath(Path.IsPathRooted(manifest.Executable)
                ? manifest.Executable : Path.Combine(root, manifest.Executable));
            if (!executable.StartsWith(release + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
                || !String.Equals(Path.GetFileName(executable), "TK Prompt Canvas.exe", StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("应用路径不在本项目的 release 目录内。");
            if (!File.Exists(executable))
                throw new FileNotFoundException("找不到应用程序，请检查发布目录是否完整。", executable);
            var start = new ProcessStartInfo(executable)
            {
                UseShellExecute = false,
                WorkingDirectory = Path.GetDirectoryName(executable),
                Arguments = String.Join(" ", args.Select(Quote)),
                WindowStyle = ProcessWindowStyle.Normal
            };
            start.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
            using (var child = Process.Start(start))
            {
                if (child == null) throw new InvalidOperationException("无法创建应用进程。");
                if (child.WaitForExit(2500) && child.ExitCode != 0)
                    throw new InvalidOperationException("应用启动失败，退出码：" + child.ExitCode);
            }
            return 0;
        }
        catch (Exception error)
        {
            string log = Path.Combine(root, "launcher-error.log");
            try
            {
                File.WriteAllText(log, DateTime.UtcNow.ToString("o") + Environment.NewLine
                    + error.GetType().Name + ": " + error.Message + Environment.NewLine, new UTF8Encoding(false));
            }
            catch { log = "（日志无法写入）"; }
            MessageBox.Show("TK Prompt Canvas 未能启动。\n\n" + error.Message + "\n\n诊断记录：" + log,
                "TK Prompt Canvas", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}

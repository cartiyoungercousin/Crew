// Builds claude.exe for the live checks
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;

class Launcher
{
    static int Main(string[] args)
    {
        string dir = Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location);
        var sb = new StringBuilder();
        sb.Append("\"" + Path.Combine(dir, "mock-claude.mjs") + "\"");
        foreach (string a in args) sb.Append(" \"" + a.Replace("\"", "\\\"") + "\"");
        var psi = new ProcessStartInfo("node", sb.ToString());
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardInput = true;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        Process p = Process.Start(psi);
        var tin = new Thread(() =>
        {
            try { Console.OpenStandardInput().CopyTo(p.StandardInput.BaseStream); p.StandardInput.Close(); } catch { }
        });
        var tout = new Thread(() => Pump(p.StandardOutput.BaseStream, Console.OpenStandardOutput()));
        var terr = new Thread(() => Pump(p.StandardError.BaseStream, Console.OpenStandardError()));
        tin.IsBackground = true;
        tin.Start(); tout.Start(); terr.Start();
        p.WaitForExit();
        tout.Join(); terr.Join();
        return p.ExitCode;
    }

    static void Pump(Stream from, Stream to)
    {
        var buf = new byte[8192];
        int n;
        try
        {
            while ((n = from.Read(buf, 0, buf.Length)) > 0) { to.Write(buf, 0, n); to.Flush(); }
        }
        catch { }
    }
}

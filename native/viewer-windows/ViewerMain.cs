// Copyright (c) 2026 Desktop Link contributors. MIT; see ../../LICENSE.
using System;
using System.Windows.Forms;

namespace DesktopLink.Viewer {
    internal static class ViewerMain {
        [STAThread] public static int Main(string[] args) {
            if (args.Length != 3 || args[0] != "--viewer" || args[1] != "view" && args[1] != "control" || args[2] != "zh" && args[2] != "en") return 2;
            if (!OperatingSystem.IsWindowsVersionAtLeast(10, 0, 19041) || !Console.IsInputRedirected || !Console.IsOutputRedirected) return 2;
            Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var viewer = new ViewerWindow(args[1] == "control", args[2] == "zh")) {
                try { Application.Run(viewer); }
                finally { viewer.CompleteOutput(); }
            }
            return 0;
        }
    }
}

// Copyright (c) 2026 Desktop Link contributors. MIT.
using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows.Forms;
namespace DesktopLink {
    internal static class MainProgram {
        [STAThread] public static int Main(){
            // No command-line automation/approval/test backend in the shipping helper.
            if(Environment.GetCommandLineArgs().Length!=1)return 2;
            if(Environment.OSVersion.Version.Major<10||Environment.OSVersion.Version.Build<19041){Console.Out.WriteLine("{\"id\":\"\",\"ok\":false,\"error\":{\"code\":\"unsupported_os\",\"message\":\"Windows 10 build 19041 or newer is required\"}}");return 2;}
            uint own=(uint)Process.GetCurrentProcess().Id;
            if(Win32.Elevated(own)){Console.Out.WriteLine("{\"id\":\"\",\"ok\":false,\"error\":{\"code\":\"elevation_refused\",\"message\":\"Run Desktop Link as an ordinary user; elevated helper execution is refused\"}}");return 2;}
            if(!Win32.SetProcessDpiAwarenessContext(new IntPtr(-4))){Console.Out.WriteLine("{\"id\":\"\",\"ok\":false,\"error\":{\"code\":\"dpi_unavailable\",\"message\":\"Per-monitor DPI v2 context cannot be established\"}}");return 2;}
            Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
            var dispatcher=new Control();dispatcher.CreateControl();IntPtr handle=dispatcher.Handle;
            var clock=Stopwatch.StartNew();Engine engine=null;Output output=null;bool quitting=false;
            Action<Action> post=a=>{try{dispatcher.BeginInvoke(a);}catch{}};
            Action<string> terminate=reason=>{
                if(quitting)return;quitting=true;
                // Watchdog limits a stalled screen API or stdout. Graceful paths
                // revoke and release first. Forced termination cannot guarantee ups.
                var watchdog=new Thread(()=>{Thread.Sleep(3000);Environment.Exit(0);}){IsBackground=true};watchdog.Start();
                engine.Terminate(reason);output.Finish();
                var drain=new Thread(()=>{output.Drained.WaitOne(2000);post(()=>Application.ExitThread());}){IsBackground=true};drain.Start();
            };
            output=new Output(()=>post(()=>terminate("stdout_closed")));
            engine=new Engine(new WindowsDesktop(),new LocalUI(),output,()=>clock.Elapsed.TotalSeconds,a=>ThreadPool.QueueUserWorkItem(_=>a()),post,new WindowsGrantStore());
            engine.Quit=()=>terminate("shutdown");
            Console.CancelKeyPress+=(s,e)=>{e.Cancel=true;post(()=>terminate("signal"));};
            Application.ApplicationExit+=(s,e)=>{engine.Terminate("application_exit");};
            var timer=new System.Windows.Forms.Timer{Interval=50};timer.Tick+=(s,e)=>engine.Tick();timer.Start();
            var admission=new Semaphore(64,64);
            var reader=new Thread(()=>{
                try{var input=Console.OpenStandardInput();var lines=new Lines();var chunk=new byte[4096];int count;
                    Action<Action> enqueue=a=>{admission.WaitOne();post(()=>{try{if(!quitting)a();}finally{admission.Release();}});};
                    while((count=input.Read(chunk,0,chunk.Length))>0)lines.Consume(chunk,count,line=>enqueue(()=>engine.Receive(line)),()=>enqueue(()=>output.Error("",new Failure("line_too_large","stdin line exceeds 65536 bytes"))));
                    post(()=>terminate("stdin_eof"));
                }catch{post(()=>terminate("stdin_error"));}
            }){IsBackground=true,Name="desktop-link.stdin"};reader.Start();
            Application.Run();timer.Stop();timer.Dispose();dispatcher.Dispose();return 0;
        }
    }
}

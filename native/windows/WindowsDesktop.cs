// Copyright (c) 2026 Desktop Link contributors. MIT. Public Win32 APIs only.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace DesktopLink {
    internal static class Win32 {
        [StructLayout(LayoutKind.Sequential)] internal struct Point {public int X,Y;}
        [StructLayout(LayoutKind.Sequential)] internal struct MouseInput {public int Dx,Dy;public uint Data,Flags,Time;public UIntPtr Extra;}
        [StructLayout(LayoutKind.Sequential)] internal struct KeyInput {public ushort Vk,Scan;public uint Flags,Time;public UIntPtr Extra;}
        [StructLayout(LayoutKind.Explicit)] internal struct InputUnion {[FieldOffset(0)]public MouseInput Mouse;[FieldOffset(0)]public KeyInput Key;}
        [StructLayout(LayoutKind.Sequential)] internal struct Input {public uint Type;public InputUnion U;}
        [DllImport("user32.dll",SetLastError=true)]internal static extern bool SetProcessDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll",SetLastError=true)]internal static extern IntPtr OpenInputDesktop(uint flags,bool inherit,uint access);
        [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)]internal static extern bool GetUserObjectInformation(IntPtr obj,int index,StringBuilder text,uint count,out uint needed);
        [DllImport("user32.dll")]internal static extern bool CloseDesktop(IntPtr desktop);
        [DllImport("user32.dll")]internal static extern int GetSystemMetrics(int index);
        [DllImport("user32.dll",SetLastError=true)]internal static extern uint SendInput(uint count,Input[] inputs,int size);
        [DllImport("user32.dll")]internal static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")]internal static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
        [DllImport("user32.dll")]internal static extern IntPtr WindowFromPoint(Point point);
        [DllImport("user32.dll")]internal static extern bool RegisterHotKey(IntPtr hwnd,int id,uint modifiers,uint key);
        [DllImport("user32.dll")]internal static extern bool UnregisterHotKey(IntPtr hwnd,int id);
        [DllImport("user32.dll")]internal static extern bool ShowWindow(IntPtr hwnd,int command);
        [DllImport("user32.dll")]internal static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("kernel32.dll",SetLastError=true)]internal static extern IntPtr OpenProcess(uint access,bool inherit,uint pid);
        [DllImport("kernel32.dll")]internal static extern bool CloseHandle(IntPtr handle);
        [DllImport("advapi32.dll",SetLastError=true)]internal static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
        [DllImport("advapi32.dll",SetLastError=true)]internal static extern bool GetTokenInformation(IntPtr token,int info,out int value,int length,out int needed);
        [DllImport("wtsapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)]internal static extern bool WTSQuerySessionInformation(IntPtr server,int session,int info,out IntPtr buffer,out uint count);
        [DllImport("wtsapi32.dll")]internal static extern void WTSFreeMemory(IntPtr buffer);
        [DllImport("user32.dll")]internal static extern IntPtr GetDC(IntPtr hwnd);
        [DllImport("user32.dll")]internal static extern int ReleaseDC(IntPtr hwnd,IntPtr dc);
        [DllImport("gdi32.dll",SetLastError=true)]internal static extern bool BitBlt(IntPtr target,int x,int y,int width,int height,IntPtr source,int sx,int sy,uint operation);
        [DllImport("user32.dll",SetLastError=true)]internal static extern bool SetWindowDisplayAffinity(IntPtr hwnd,uint affinity);
        internal static bool DefaultDesktop(){
            IntPtr d=OpenInputDesktop(0,false,1);if(d==IntPtr.Zero)return false;
            try{uint needed;var s=new StringBuilder(256);return GetUserObjectInformation(d,2,s,512,out needed)&&s.ToString()=="Default";}finally{CloseDesktop(d);}
        }
        internal static bool ActiveSession(){IntPtr b;uint count;if(!WTSQuerySessionInformation(IntPtr.Zero,-1,8,out b,out count))return false;try{return count>=4&&Marshal.ReadInt32(b)==0;}finally{WTSFreeMemory(b);}}
        internal static bool Elevated(uint pid){
            IntPtr p=OpenProcess(0x1000,false,pid);if(p==IntPtr.Zero)throw new Failure("protected_process","Cannot verify foreground process privilege");
            try{IntPtr t;if(!OpenProcessToken(p,8,out t))throw new Failure("protected_process","Cannot verify foreground token");try{int v,n;if(!GetTokenInformation(t,20,out v,4,out n))throw new Failure("protected_process","Cannot inspect foreground privilege");return v!=0;}finally{CloseHandle(t);}}finally{CloseHandle(p);}
        }
    }
    internal sealed class WindowsDesktop : IDesktop {
        readonly HeldInput held;Bounds display,desktop;
        public WindowsDesktop(){held=new HeldInput(Send);}
        Screen Find(string id){foreach(Screen s in Screen.AllScreens)if(Id(s)==id)return s;throw new Failure("display_unavailable","Selected display is unavailable");}
        static string Id(Screen s){var m=Regex.Match(s.DeviceName,@"DISPLAY([0-9]+)$");if(!m.Success)throw new Failure("sources_failed","Display identifier is unsupported");return uint.Parse(m.Groups[1].Value).ToString();}
        public object[] Sources(){Check(false);var a=new List<object>();foreach(Screen s in Screen.AllScreens){if(a.Count>=32)break;Bounds b=Display(Id(s));a.Add(new{id=Id(s),name=s.DeviceName+(s.Primary?" (primary)":""),width=b.Width,height=b.Height});}return a.ToArray();}
        public Bounds Display(string id){Rectangle r=Find(id).Bounds;if(r.Width<1||r.Height<1||r.Width>16384||r.Height>16384)throw new Failure("display_unavailable","Display dimensions are unsupported");return new Bounds(r.X,r.Y,r.Width,r.Height);}
        public Bounds VirtualDesktop(){return new Bounds(Win32.GetSystemMetrics(76),Win32.GetSystemMetrics(77),Win32.GetSystemMetrics(78),Win32.GetSystemMetrics(79));}
        public void Check(bool control){
            if(!Win32.ActiveSession()||!Win32.DefaultDesktop())throw new Failure("desktop_unavailable","Lock, login, disconnected session and UAC/security desktops are unsupported; request again locally");
            if(control){uint pid;IntPtr w=Win32.GetForegroundWindow();if(w==IntPtr.Zero)throw new Failure("foreground_unavailable","No eligible foreground window");Win32.GetWindowThreadProcessId(w,out pid);if(Win32.Elevated(pid))throw new Failure("uac_unsupported","Elevated/protected foreground applications cannot be controlled; no elevation is attempted");}
        }
        public void Inject(InputEvent e,Bounds selected,Bounds virtualBounds){Check(true);display=selected;desktop=virtualBounds;held.Inject(e);}
        void Send(InputEvent e){
            // Cleanup never targets the secure desktop. UIPI remains enforced by
            // Windows; it can reject release delivery after a desktop switch.
            if(!Win32.DefaultDesktop())throw new Failure("desktop_unavailable","Cannot inject on a security desktop");
            var list=new List<Win32.Input>();
            if(e.Type=="key"){
                ushort code=KeyMap.Codes[e.Code];list.Add(new Win32.Input{Type=1,U=new Win32.InputUnion{Key=new Win32.KeyInput{Scan=(ushort)(code&255),Flags=(uint)(8+((code&0xff00)!=0?1:0)+(!e.Down?2:0))}}});
            }else{
                if(!double.IsNaN(e.X)){
                    int[] p=Geometry.Absolute(e.X,e.Y,display,desktop);
                    int px=display.X+(int)Math.Round(e.X*(display.Width-1)),py=display.Y+(int)Math.Round(e.Y*(display.Height-1));uint targetPid;Win32.GetWindowThreadProcessId(Win32.WindowFromPoint(new Win32.Point{X=px,Y=py}),out targetPid);
                    if(targetPid==(uint)System.Diagnostics.Process.GetCurrentProcess().Id)throw new Failure("local_ui_protected","Remote pointer input cannot operate the helper's local approval or stop UI");
                    list.Add(new Win32.Input{Type=0,U=new Win32.InputUnion{Mouse=new Win32.MouseInput{Dx=p[0],Dy=p[1],Flags=0x8000|0x4000|1}}});
                }
                if(e.Type=="button")list.Add(Mouse(e.Button=="left"?(e.Down?2u:4u):(e.Down?8u:16u),0));
                if(e.Type=="scroll"){
                    // Browser deltas are down/right positive. Win32 vertical wheel
                    // is up-positive, horizontal is right-positive. Pixel scrolling
                    // maps to wheel units in this MVP, not smooth precision scrolling.
                    if(e.Dy!=0)list.Add(Mouse(0x800,unchecked((uint)(int)Math.Round(-e.Dy))));
                    if(e.Dx!=0)list.Add(Mouse(0x1000,unchecked((uint)(int)Math.Round(e.Dx))));
                }
            }
            var a=list.ToArray();if(a.Length>0&&Win32.SendInput((uint)a.Length,a,Marshal.SizeOf(typeof(Win32.Input)))!=(uint)a.Length)throw new Failure("input_failed","SendInput was rejected or partially delivered; UIPI is not bypassed");
        }
        static Win32.Input Mouse(uint flags,uint data){return new Win32.Input{Type=0,U=new Win32.InputUnion{Mouse=new Win32.MouseInput{Flags=flags,Data=data}}};}
        public void ReleaseAll(){held.ReleaseAll();}
        public byte[] Capture(Bounds b,int width,int height){
            Check(false);
            // Public GDI screen copy on the ordinary interactive desktop only.
            // No PrintWindow fallback or protected-content recovery. OS-excluded
            // windows/DRM may appear black and are never bypassed.
            using(var raw=new Bitmap(b.Width,b.Height,PixelFormat.Format24bppRgb)){
                using(var g=Graphics.FromImage(raw)){
                    IntPtr target=g.GetHdc(),source=Win32.GetDC(IntPtr.Zero);
                    try{if(source==IntPtr.Zero||!Win32.BitBlt(target,0,0,b.Width,b.Height,source,b.X,b.Y,0x00cc0020|0x40000000))throw new Failure("capture_failed","GDI cannot capture the selected ordinary desktop");}
                    finally{if(source!=IntPtr.Zero)Win32.ReleaseDC(IntPtr.Zero,source);g.ReleaseHdc(target);}
                }
                using(var resized=new Bitmap(width,height,PixelFormat.Format24bppRgb)){
                    using(var g=Graphics.FromImage(resized)){g.InterpolationMode=InterpolationMode.HighQualityBilinear;g.DrawImage(raw,new Rectangle(0,0,width,height));}
                    ImageCodecInfo codec=null;foreach(var c in ImageCodecInfo.GetImageEncoders())if(c.MimeType=="image/jpeg")codec=c;if(codec==null)throw new Failure("jpeg_unavailable","System JPEG codec unavailable");
                    foreach(long quality in new long[]{70,50,30,15})using(var stream=new MemoryStream())using(var parameters=new EncoderParameters(1)){parameters.Param[0]=new EncoderParameter(System.Drawing.Imaging.Encoder.Quality,quality);resized.Save(stream,codec,parameters);if(stream.Length<=2*1024*1024)return stream.ToArray();}
                    throw new Failure("frame_bounds","JPEG cannot fit the 2 MiB bound");
                }
            }
        }
    }
}

// Copyright (c) 2026 Desktop Link contributors. MIT.
using System;
using System.Drawing;
using System.Windows.Forms;
namespace DesktopLink {
    internal sealed class ClickButton : Button {
        readonly Action clicked;
        public ClickButton(string text,Action clicked){Text=text;this.clicked=clicked;TabStop=false;}
        // A positive approval requires a pointer click, not Enter, Space or an
        // exposed automation/RPC approve command. Other local processes are trusted.
        protected override void OnClick(EventArgs e) { }
        protected override void OnMouseUp(MouseEventArgs e){base.OnMouseUp(e);if(e.Button==MouseButtons.Left&&ClientRectangle.Contains(e.Location))clicked();}
    }
    internal sealed class LocalUI : ILocalUI {
        Form consent;SharingForm sharing;Timer timeout;Action<bool> completion;
        System.Threading.Mutex desktopLock;bool ownsLock;
        public void Confirm(StartOptions o,Action<bool> done){
            Cancel();
            if(desktopLock==null)desktopLock=new System.Threading.Mutex(false,"Local\\DesktopLink.Attended.SingleSession");
            if(!ownsLock){try{ownsLock=desktopLock.WaitOne(0);}catch(System.Threading.AbandonedMutexException){ownsLock=true;}}
            if(!ownsLock)throw new Failure("busy","Another Desktop Link helper already owns this interactive desktop");
            completion=done;var f=new Form{Text="Desktop Link - Local approval / 本机确认",Width=680,Height=500,AutoScaleMode=AutoScaleMode.Dpi,StartPosition=FormStartPosition.CenterScreen,TopMost=true,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false};consent=f;
            var label=new TextBox{ReadOnly=true,Multiline=true,BorderStyle=BorderStyle.None,Dock=DockStyle.Fill,Font=new Font(SystemFonts.MessageBoxFont.FontFamily,11),Text="Accept remote assistance / 接受远程协助\r\n\r\nClaimed peer / 对方自称："+o.PeerName+"\r\nPinned fingerprint / 已固定指纹：\r\n"+o.Fingerprint+"\r\n\r\nDisplay / 显示器："+o.DisplayId+"\r\nScope / 权限："+(o.Control?"Screen + keyboard/mouse control / 屏幕及键鼠控制":"Screen view only; no input / 仅观看，不能输入")+"\r\n\r\nOne session only. No unattended, UAC, lock or login access.\r\n仅本次授权，不含无人值守、UAC、锁屏或登录。"};
            var row=new FlowLayoutPanel{Dock=DockStyle.Bottom,Height=55,FlowDirection=FlowDirection.RightToLeft};
            var cancel=new Button{Text="Cancel / 取消",Width=140,Height=35};cancel.Click+=(s,e)=>Finish(false);
            row.Controls.Add(cancel);row.Controls.Add(new ClickButton("Start / 开始本次共享",()=>Finish(true)){Width=190,Height=35});f.Controls.Add(label);f.Controls.Add(row);f.CancelButton=cancel;f.FormClosed+=(s,e)=>{if(consent==f)Finish(false);};
            timeout=new Timer{Interval=60000};timeout.Tick+=(s,e)=>Finish(false);timeout.Start();f.Show();f.Activate();
        }
        void Finish(bool yes){var done=completion;completion=null;if(timeout!=null){timeout.Stop();timeout.Dispose();timeout=null;}var f=consent;consent=null;if(f!=null){f.Close();f.Dispose();}if(done!=null)done(yes);}
        public void Cancel(){Finish(false);}
        public void ShowSharing(StartOptions o,Action stop){
            if(sharing!=null)throw new Failure("indicator_unavailable","Local sharing indicator already exists");
            sharing=new SharingForm(stop){Text="Desktop Link - Sharing / 正在共享",TopMost=true,Width=460,Height=190,StartPosition=FormStartPosition.Manual,Location=new Point(20,20),FormBorderStyle=FormBorderStyle.FixedToolWindow,ShowInTaskbar=true};
            var title=new Label{Dock=DockStyle.Fill,Text="Desktop Link · "+(o.Control?"CONTROL / 控制":"VIEW ONLY / 只看")+"\r\nDisplay / 显示器 "+o.DisplayId+"\r\nCtrl + Alt + F12: Emergency stop / 紧急停止",TextAlign=ContentAlignment.MiddleCenter};
            var button=new Button{Dock=DockStyle.Bottom,Height=48,Text="Emergency stop sharing / 立即停止共享"};button.Click+=(s,e)=>stop();sharing.Controls.Add(title);sharing.Controls.Add(button);sharing.Show();
            if(!sharing.Visible||!Win32.RegisterHotKey(sharing.Handle,58901,0x4000|2|1,0x7b)){HideSharing();throw new Failure("indicator_unavailable","Cannot register local Ctrl+Alt+F12 emergency stop; sharing is refused");}
            // Supported Windows exclusion flag: never bypass protected windows.
            // A failure here affects only indicator visibility in frames, not consent.
            Win32.SetWindowDisplayAffinity(sharing.Handle,0x11);
        }
        public void HideSharing(){var s=sharing;sharing=null;if(s!=null){s.ClosingByHelper=true;Win32.UnregisterHotKey(s.Handle,58901);s.Close();s.Dispose();}if(ownsLock){ownsLock=false;desktopLock.ReleaseMutex();}}
    }
    internal sealed class SharingForm : Form {
        readonly Action stop;public bool ClosingByHelper;
        public SharingForm(Action stop){this.stop=stop;}
        protected override void WndProc(ref Message m){if(m.Msg==0x312){stop();return;}base.WndProc(ref m);}
        protected override void OnFormClosing(FormClosingEventArgs e){if(!ClosingByHelper){e.Cancel=true;stop();}base.OnFormClosing(e);}
        protected override void OnResize(EventArgs e){base.OnResize(e);if(WindowState==FormWindowState.Minimized)stop();}
    }
}

// Copyright (c) 2026 Desktop Link contributors. MIT.
using System;
using System.Drawing;
using System.Windows.Forms;
namespace DesktopLink {
    internal sealed class ClickButton : Button {
        readonly Action clicked;readonly PointerClickGate gate=new PointerClickGate();
        public ClickButton(string text,Action clicked){Text=text;this.clicked=clicked;TabStop=false;}
        // Explicit down AND up on this button; no release-only/drag-in approval.
        // Keyboard/programmatic Click cannot approve. Local OS processes are trusted.
        protected override void OnClick(EventArgs e) { }
        protected override void OnMouseDown(MouseEventArgs e){gate.Press(e.Button==MouseButtons.Left,ClientRectangle.Contains(e.Location));base.OnMouseDown(e);}
        protected override void OnMouseUp(MouseEventArgs e){bool accepted=gate.Release(e.Button==MouseButtons.Left,ClientRectangle.Contains(e.Location));base.OnMouseUp(e);if(accepted&&Enabled)clicked();}
        protected override void OnMouseLeave(EventArgs e){gate.Cancel();base.OnMouseLeave(e);}
        protected override void OnLostFocus(EventArgs e){gate.Cancel();base.OnLostFocus(e);}
    }
    internal sealed class LocalUI : ILocalUI {
        Form consent;SharingForm sharing;Timer timeout;Action<bool> completion;
        System.Threading.Mutex desktopLock;bool ownsLock;
        public void Acquire(){
            Cancel();
            if(desktopLock==null)desktopLock=new System.Threading.Mutex(false,"Local\\DesktopLink.Attended.SingleSession");
            if(!ownsLock){try{ownsLock=desktopLock.WaitOne(0);}catch(System.Threading.AbandonedMutexException){ownsLock=true;}}
            if(!ownsLock)throw new Failure("busy","Another Desktop Link helper already owns this interactive desktop");
        }
        public void Confirm(StartOptions o,Action<bool> done){
            completion=done;var f=new Form{Text="Desktop Link - Local approval / 本机确认",Width=680,Height=570,AutoScaleMode=AutoScaleMode.Dpi,StartPosition=FormStartPosition.CenterScreen,TopMost=true,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,ShowInTaskbar=true};consent=f;
            var label=new TextBox{ReadOnly=true,Multiline=true,BorderStyle=BorderStyle.None,Dock=DockStyle.Fill,Font=new Font(SystemFonts.MessageBoxFont.FontFamily,11),Text="Accept remote assistance / 接受远程协助\r\n\r\nClaimed peer / 对方自称："+o.PeerName+"\r\nPinned fingerprint / 已固定指纹：\r\n"+o.Fingerprint+"\r\n\r\nDisplay / 显示器："+o.DisplayId+"\r\nScope / 权限："+(o.Control?"Screen + keyboard/mouse control / 屏幕及键鼠控制":"Screen view only; no input / 仅观看，不能输入")+(o.DirectId==null?"\r\n\r\nOne session only / 仅本次授权。":o.Permanent?"\r\n\r\n永久允许此设备免确认重连，重启后仍有效，直到撤销。\r\nAllow future connections without prompts, including after restart, until revoked.\r\nCtrl+Alt+F12 停止并撤销。Remote ID: "+o.RemoteId:"\r\n\r\n允许此设备在 8 小时内免确认重连，关闭面板后仍有效。\r\nAllow reconnection without prompts for 8 hours, even with the panel closed.\r\nCtrl+Alt+F12 停止共享并撤销直连。可在远程桌面面板随时撤销。\r\nRemote ID: "+o.RemoteId)};
            var row=new TableLayoutPanel{Dock=DockStyle.Bottom,Height=75,ColumnCount=3,RowCount=1,Padding=new Padding(8)};
            row.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,40));row.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,20));row.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,40));
            var cancel=new Button{Text="取消本次请求 / Cancel",Dock=DockStyle.Fill,Font=new Font(SystemFonts.MessageBoxFont,FontStyle.Bold),DialogResult=DialogResult.None};cancel.Click+=(s,e)=>Finish(false);
            var start=new ClickButton("允许本次只看 / Start view",()=>Finish(true)){Dock=DockStyle.Fill,Enabled=false};if(o.Control)start.Text="允许本次控制 / Start control";
            if(o.DirectId!=null)start.Text=o.Control?"允许 8 小时控制 / Control 8h":"允许 8 小时只看 / View 8h";
            if(o.Permanent)start.Text=o.Control?"永久允许控制 / Always control":"永久允许只看 / Always view";
            row.Controls.Add(cancel,0,0);row.Controls.Add(start,2,0);f.Controls.Add(label);f.Controls.Add(row);f.CancelButton=cancel;f.FormClosed+=(s,e)=>{if(consent==f)Finish(false);};
            // Safe default focus on Cancel, plus an initial activation delay.
            // A separate clear pointer click is required for Start after settling.
            var arm=new Timer{Interval=1000};arm.Tick+=(s,e)=>{arm.Stop();if(consent==f&&!f.IsDisposed)start.Enabled=true;};arm.Start();f.FormClosed+=(s,e)=>{arm.Stop();arm.Dispose();};
            timeout=new Timer{Interval=60000};timeout.Tick+=(s,e)=>Finish(false);timeout.Start();f.Show();
            // A GUI host may spawn the helper with STARTF_USESHOWWINDOW/SW_HIDE.
            // WinForms can then mark it visible while Windows hides the first
            // top-level window. Explicitly show only this helper-owned consent.
            // Never bring to front by input simulation or attach another thread.
            Win32.ShowWindow(f.Handle,5);f.Activate();cancel.Select();
            if(!Win32.IsWindowVisible(f.Handle)){Finish(false);throw new Failure("consent_unavailable","Cannot establish visible local consent window");}
        }
        void Finish(bool yes){var done=completion;completion=null;if(timeout!=null){timeout.Stop();timeout.Dispose();timeout=null;}var f=consent;consent=null;if(f!=null){f.Close();f.Dispose();}if(done!=null)done(yes);}
        public void Cancel(){Finish(false);}
        public void ShowSharing(StartOptions o,Action stop){
            if(sharing!=null)throw new Failure("indicator_unavailable","Local sharing indicator already exists");
            sharing=new SharingForm(stop){Text="Desktop Link - Sharing / 正在共享",TopMost=true,Width=460,Height=190,StartPosition=FormStartPosition.Manual,Location=new Point(20,20),FormBorderStyle=FormBorderStyle.FixedToolWindow,ShowInTaskbar=true};
            var title=new Label{Dock=DockStyle.Fill,Text="Desktop Link · "+(o.DirectId==null?"":"直连 / Direct · ")+(o.Control?"CONTROL / 控制":"VIEW ONLY / 只看")+"\r\nDisplay / 显示器 "+o.DisplayId+"\r\nCtrl + Alt + F12: Emergency stop / 紧急停止",TextAlign=ContentAlignment.MiddleCenter};
            var button=new Button{Dock=DockStyle.Bottom,Height=48,Text="Emergency stop sharing / 立即停止共享"};button.Click+=(s,e)=>stop();sharing.Controls.Add(title);sharing.Controls.Add(button);sharing.Show();Win32.ShowWindow(sharing.Handle,5);
            if(!sharing.Visible||!Win32.IsWindowVisible(sharing.Handle)||!Win32.RegisterHotKey(sharing.Handle,58901,0x4000|2|1,0x7b)){HideSharing();throw new Failure("indicator_unavailable","Cannot register local Ctrl+Alt+F12 emergency stop; sharing is refused");}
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

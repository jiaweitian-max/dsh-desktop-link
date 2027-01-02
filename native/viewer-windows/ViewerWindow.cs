// Copyright (c) 2026 Desktop Link contributors. MIT; see ../../LICENSE.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace DesktopLink.Viewer {
    internal sealed class ViewerOutput {
        readonly BlockingCollection<byte[]> pending = new BlockingCollection<byte[]>(64);
        readonly ManualResetEvent drained = new ManualResetEvent(false);

        internal ViewerOutput(Action failed) {
            var writer = new Thread(delegate () {
                try {
                    using (var stream = Console.OpenStandardOutput()) {
                        foreach (var bytes in pending.GetConsumingEnumerable()) {
                            stream.Write(bytes, 0, bytes.Length);
                            stream.WriteByte(10);
                            stream.Flush();
                        }
                    }
                } catch (IOException) { failed(); }
                catch (ObjectDisposedException) { failed(); }
                finally { drained.Set(); }
            });
            writer.IsBackground = true;
            writer.Name = "desktop-link-viewer.stdout";
            writer.Start();
        }

        internal bool Post<T>(T value, bool droppable) {
            // Moving the pointer can be coalesced; focus, key and button changes cannot.
            if (droppable && pending.Count >= 16) return true;
            var bytes = JsonSerializer.SerializeToUtf8Bytes(value);
            return bytes.Length <= 512 && !pending.IsAddingCompleted && pending.TryAdd(bytes);
        }

        internal void Complete() {
            pending.CompleteAdding();
            drained.WaitOne(500); // Bound shutdown even if the host died or stopped reading.
        }
    }

    internal sealed class ViewerWindow : Form, IMessageFilter {
        const int WM_KEYDOWN = 0x0100, WM_KEYUP = 0x0101, WM_SYSKEYDOWN = 0x0104, WM_SYSKEYUP = 0x0105;
        const int WM_MOUSEHWHEEL = 0x020e;
        readonly bool control, chinese;
        readonly ViewerCanvas canvas;
        readonly Label status;
        readonly ViewerOutput output;
        readonly HashSet<string> keys = new HashSet<string>();
        readonly HashSet<MouseButtons> buttons = new HashSet<MouseButtons>();
        readonly TaskCompletionSource<bool> closed = new TaskCompletionSource<bool>();
        readonly Stopwatch time = Stopwatch.StartNew();
        long lastMove = -40;
        long lastSequence = -1;
        bool ready, active, closing, armed, failed;

        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();

        internal ViewerWindow(bool control, bool chinese) {
            this.control = control;
            this.chinese = chinese;
            Text = "Desktop Link — " + (control ? T("远程控制", "Remote control") : T("仅观看", "View only"));
            AutoScaleMode = AutoScaleMode.Dpi;
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(360, 250);
            ClientSize = new Size(980, 620);
            ShowInTaskbar = true;
            var primary = Screen.PrimaryScreen;
            if (primary != null) {
                var area = primary.WorkingArea.Size;
                ClientSize = new Size(Math.Min(ClientSize.Width, Math.Max(360, area.Width - 80)), Math.Min(ClientSize.Height, Math.Max(250, area.Height - 100)));
            }
            status = new Label { TextAlign = ContentAlignment.MiddleLeft, Height = 29, Dock = DockStyle.Bottom, AutoEllipsis = true, Padding = new Padding(9, 0, 9, 0), BackColor = SystemColors.Control, ForeColor = SystemColors.ControlText };
            canvas = new ViewerCanvas(T("正在等待远端画面…", "Waiting for the remote desktop…"));
            Controls.Add(canvas);
            Controls.Add(status);
            canvas.MouseDown += PointerDown;
            canvas.MouseUp += PointerUp;
            canvas.MouseMove += PointerMove;
            canvas.MouseWheel += delegate (object sender, MouseEventArgs e) { ForwardScroll(e.Location, 0, -e.Delta); };
            canvas.MouseCaptureChanged += delegate { if (!canvas.Capture && buttons.Count != 0) PauseInput(); };
            canvas.LostFocus += delegate { if (armed) PauseInput(); };
            Activated += delegate { RefreshFocus(); };
            Deactivate += delegate { SuspendFocus(); };
            Resize += delegate { if (WindowState == FormWindowState.Minimized) SuspendFocus(); else RefreshFocus(); };
            output = new ViewerOutput(delegate { RequestClose(true); });
            UpdateStatus();
        }

        string T(string zh, string en) { return chinese ? zh : en; }

        protected override void OnShown(EventArgs e) {
            base.OnShown(e);
            // Node can spawn with STARTF_USESHOWWINDOW / SW_HIDE. Show our own
            // ordinary window explicitly, without injecting input or elevating.
            ShowWindow(Handle, 5);
            if (!IsWindowVisible(Handle)) { RequestClose(); return; }
            Activate();
            canvas.Focus();
            Application.AddMessageFilter(this);
            ready = Post(new { type = "ready" });
            if (!ready) return;
            active = IsActive();
            Post(new { type = "focus", focused = active });
            UpdateStatus();
            var reader = new Thread(ReadFrames);
            reader.IsBackground = true;
            reader.Name = "desktop-link-viewer.stdin";
            reader.Start();
        }

        bool IsActive() { return IsHandleCreated && GetForegroundWindow() == Handle && Visible && WindowState != FormWindowState.Minimized; }

        void UpdateStatus() {
            if (!control) status.Text = T("仅观看 · Esc 结束观看", "View only · Esc to stop viewing");
            else if (canvas.Image == null || !active) status.Text = T("键鼠已暂停 · Esc 结束观看", "Remote input paused · Esc to stop viewing");
            else if (!armed) status.Text = T("点击远端画面以启用键鼠 · Esc 结束观看", "Click the remote display to enable input · Esc to stop viewing");
            else status.Text = T("键鼠控制中 · 离开窗口即暂停 · Esc 结束观看", "Remote input active · Switch windows to pause · Esc to stop viewing");
        }

        void RefreshFocus() {
            if (!ready || closing) return;
            bool focused = IsActive();
            if (focused == active) return;
            if (!focused) { SuspendFocus(); return; }
            active = true;
            Post(new { type = "focus", focused = true });
            UpdateStatus();
        }

        void SuspendFocus() {
            if (!ready || closing || !active) return;
            active = false;
            ClearLocalInput();
            // Host releases its tracked keys/buttons and discards queued input.
            // The frame reader and viewing window continue running.
            Post(new { type = "focus", focused = false });
            UpdateStatus();
        }

        void ClearLocalInput() {
            armed = false;
            keys.Clear();
            buttons.Clear();
            if (canvas.Capture) canvas.Capture = false;
        }

        void PauseInput() {
            // Mouse capture can be lost while the top-level still has focus.
            // Send an ordered release fence to drop any pressed buttons/keys.
            bool release = armed && active && !closing;
            ClearLocalInput();
            if (release) {
                Post(new { type = "focus", focused = false });
                if (IsActive()) Post(new { type = "focus", focused = true });
                else active = false;
            }
            UpdateStatus();
        }

        bool CanSend() { return ready && !closing && control && active && IsActive() && armed && canvas.Focused && canvas.Image != null; }

        bool Post<T>(T value, bool droppable = false) {
            if (output.Post(value, droppable)) return true;
            RequestClose(true);
            return false;
        }

        void ReadFrames() {
            bool invalid = false;
            try {
                using (var input = Console.OpenStandardInput()) {
                    var lines = new ViewerLines(input);
                    byte[] line;
                    while ((line = lines.ReadLine()) != null) {
                        var command = ViewerCommand.Parse(line);
                        if (command.Close) break;
                        Bitmap bitmap = Decode(command);
                        var handled = new TaskCompletionSource<bool>();
                        try {
                            // One outstanding frame at most. Its ACK means the new
                            // bitmap was committed on the UI thread, even minimized.
                            if (!Dispatch(delegate {
                                var image = Interlocked.Exchange(ref bitmap, null);
                                try {
                                    if (image == null) return;
                                    if (closing || command.Sequence <= lastSequence) {
                                        image.Dispose();
                                        if (!closing) RequestClose(true);
                                        return;
                                    }
                                    bool first = canvas.Image == null;
                                    lastSequence = command.Sequence;
                                    canvas.Set(image);
                                    if (first) UpdateStatus();
                                    Post(new { type = "frameAck", sequence = command.Sequence });
                                } finally { handled.TrySetResult(true); }
                            }) || Task.WaitAny(handled.Task, closed.Task) != 0) break;
                        } finally {
                            var pendingImage = Interlocked.Exchange(ref bitmap, null);
                            if (pendingImage != null) pendingImage.Dispose();
                        }
                    }
                }
            } catch (Exception error) {
                // Invalid data, decode failure or cut pipe: fail closed, never log pixels.
                invalid = true;
                if (!(error is IOException || error is InvalidDataException || error is JsonException || error is InvalidOperationException || error is ExternalException || error is ArgumentException || error is OutOfMemoryException)) throw;
            } finally { RequestClose(invalid); }
        }

        internal static Bitmap Decode(ViewerCommand command) {
            using (var bytes = new MemoryStream(command.Jpeg, false))
            using (var source = Image.FromStream(bytes, false, true)) {
                if (source.RawFormat.Guid != ImageFormat.Jpeg.Guid || source.Width != command.Width || source.Height != command.Height) throw ViewerCommand.Invalid();
                var result = new Bitmap(command.Width, command.Height, PixelFormat.Format24bppRgb);
                try {
                    using (var graphics = Graphics.FromImage(result)) graphics.DrawImage(source, new Rectangle(0, 0, command.Width, command.Height));
                    return result;
                } catch { result.Dispose(); throw; }
            }
        }

        bool Dispatch(MethodInvoker work) {
            try { BeginInvoke(work); return true; }
            catch (InvalidOperationException) { return false; }
        }

        void RequestClose(bool abnormal = false) {
            Dispatch(delegate {
                if (closing) return;
                failed = abnormal;
                Close();
            });
        }

        protected override void OnFormClosing(FormClosingEventArgs e) {
            if (!closing) {
                closing = true;
                if (ready && active) Post(new { type = "focus", focused = false });
                ClearLocalInput();
                if (ready && !failed) Post(new { type = "close" }); // Crash/protocol errors are reported by process exit.
                canvas.Set(null);
                closed.TrySetResult(true);
                Application.RemoveMessageFilter(this);
            }
            base.OnFormClosing(e);
        }

        internal void CompleteOutput() { output.Complete(); }

        void PointerDown(object sender, MouseEventArgs e) {
            if (!control || !active || !IsActive() || canvas.Image == null || !canvas.Destination.Contains(e.Location) || !Supported(e.Button)) return;
            canvas.Focus();
            if (!canvas.Focused) return;
            if (!armed) { armed = true; UpdateStatus(); return; } // The enabling click stays local.
            if (!CanSend() || !buttons.Add(e.Button)) return;
            canvas.Capture = true;
            Button(e, true);
        }

        void PointerUp(object sender, MouseEventArgs e) {
            if (!CanSend() || !buttons.Remove(e.Button)) return;
            Button(e, false);
            if (buttons.Count == 0) canvas.Capture = false;
        }

        static bool Supported(MouseButtons button) { return button == MouseButtons.Left || button == MouseButtons.Right; }

        void Button(MouseEventArgs e, bool down) {
            var r = canvas.Destination;
            var name = e.Button == MouseButtons.Left ? "left" : "right";
            Post(new { type = "input", @event = new { type = "button", button = name, down = down, x = ViewerGeometry.Fraction(e.X, r.X, r.Width), y = ViewerGeometry.Fraction(e.Y, r.Y, r.Height) } });
        }

        void PointerMove(object sender, MouseEventArgs e) {
            if (!CanSend() || time.ElapsedMilliseconds - lastMove < 40) return;
            var r = canvas.Destination;
            if (!r.Contains(e.Location) && buttons.Count == 0) return;
            lastMove = time.ElapsedMilliseconds;
            Post(new { type = "input", @event = new { type = "move", x = ViewerGeometry.Fraction(e.X, r.X, r.Width), y = ViewerGeometry.Fraction(e.Y, r.Y, r.Height) } }, true);
        }

        void ForwardScroll(Point location, int dx, int dy) {
            if (!CanSend()) return;
            var r = canvas.Destination;
            if (!r.Contains(location)) return;
            Post(new { type = "input", @event = new { type = "scroll", dx = Math.Max(-10000, Math.Min(dx, 10000)), dy = Math.Max(-10000, Math.Min(dy, 10000)), x = ViewerGeometry.Fraction(location.X, r.X, r.Width), y = ViewerGeometry.Fraction(location.Y, r.Y, r.Height) } });
        }

        public bool PreFilterMessage(ref Message m) {
            // A per-thread filter, restricted to this form and its canvas: no
            // global hooks, no polling, and no injected local input.
            if (!ready || closing || !IsActive() || (m.HWnd != Handle && m.HWnd != canvas.Handle)) return false;
            if (m.Msg == WM_MOUSEHWHEEL) {
                if (!CanSend()) return false;
                long data = m.LParam.ToInt64();
                var point = canvas.PointToClient(new Point(unchecked((short)data), unchecked((short)(data >> 16))));
                ForwardScroll(point, unchecked((short)(m.WParam.ToInt64() >> 16)), 0);
                return true;
            }
            bool down = m.Msg == WM_KEYDOWN || m.Msg == WM_SYSKEYDOWN;
            if (!down && m.Msg != WM_KEYUP && m.Msg != WM_SYSKEYUP) return false;
            int key = m.WParam.ToInt32();
            if (key == 0x1b) { if (down) Close(); return true; }
            long flags = m.LParam.ToInt64();
            if (key == 0x73 && (flags & 0x20000000) != 0) return false; // Local Alt+F4.
            if (!CanSend()) return false;
            string code = ViewerKeys.Name(key, flags);
            if (code == null) return false;
            bool changed = down ? (flags & 0x40000000) == 0 && keys.Add(code) : keys.Remove(code);
            if (changed) Post(new { type = "input", @event = new { type = "key", code = code, down = down } });
            return true;
        }
    }

    internal sealed class ViewerCanvas : Control {
        internal Bitmap Image { get; private set; }
        readonly string waiting;

        internal ViewerCanvas(string waiting) {
            this.waiting = waiting;
            Dock = DockStyle.Fill;
            TabStop = true;
            BackColor = Color.Black;
            ForeColor = Color.White;
            SetStyle(ControlStyles.Selectable | ControlStyles.ResizeRedraw | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint, true);
            AccessibleName = "Desktop Link";
        }

        internal Rectangle Destination { get { return Image == null ? Rectangle.Empty : ViewerGeometry.Fit(ClientSize, Image.Width, Image.Height); } }

        internal void Set(Bitmap next) {
            var previous = Image;
            Image = next;
            if (previous != null) previous.Dispose();
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e) {
            base.OnPaint(e);
            if (Image == null) {
                TextRenderer.DrawText(e.Graphics, waiting, Font, ClientRectangle, ForeColor, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
            } else {
                e.Graphics.InterpolationMode = InterpolationMode.Bilinear;
                e.Graphics.DrawImage(Image, Destination);
            }
        }
    }
}

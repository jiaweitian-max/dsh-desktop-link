// Copyright (c) 2026 Desktop Link contributors. MIT; see ../../LICENSE.
using System;
using System.Drawing;
using System.IO;
using System.Text;
using System.Text.Json;

namespace DesktopLink.Viewer {
    internal static class ViewerProtocolTests {
        static int checks;
        static void Assert(bool condition) { if (!condition) throw new Exception("Viewer test failure at check " + (checks + 1)); checks++; }
        static void Reject(Action check) {
            try { check(); }
            catch (Exception error) {
                if (!(error is IOException || error is InvalidDataException || error is JsonException || error is InvalidOperationException || error is FormatException)) throw;
                checks++;
                return;
            }
            throw new Exception("Expected rejection at check " + (checks + 1));
        }
        static byte[] Bytes(string json) { return Encoding.UTF8.GetBytes(json); }
        static readonly string Close = JsonSerializer.Serialize(new { type = "close" });

        public static int Main() {
            Assert(ViewerCommand.Parse(Bytes(Close)).Close);
            Reject(delegate { ViewerCommand.Parse(Bytes(Close.Insert(Close.Length - 1, "," + JsonSerializer.Serialize("type") + ":" + JsonSerializer.Serialize("close")))); });
            Reject(delegate { ViewerCommand.Parse(Bytes(JsonSerializer.Serialize(new { type = "close", sequence = 0 }))); });
            Reject(delegate { ViewerCommand.Parse(Bytes(JsonSerializer.Serialize(new { type = "input" }))); });
            Reject(delegate { ViewerCommand.Parse(Bytes("null")); });

            // Synthetic headers only. The tests never initialize WinForms or GDI.
            byte[] jpeg = { 255, 216, 255, 192, 0, 11, 8, 0, 2, 0, 3, 1, 1, 17, 0, 255, 218, 0, 2, 255, 217 };
            var frame = new { type = "frame", sequence = 13, width = 3, height = 2, base64 = Convert.ToBase64String(jpeg) };
            var decoded = ViewerCommand.Parse(JsonSerializer.SerializeToUtf8Bytes(frame));
            Assert(!decoded.Close && decoded.Sequence == 13 && decoded.Width == 3 && decoded.Height == 2 && decoded.Jpeg.Length == jpeg.Length);
            Reject(delegate { ViewerCommand.Parse(JsonSerializer.SerializeToUtf8Bytes(new { frame.type, frame.sequence, width = 4, frame.height, frame.base64 })); });
            Reject(delegate { ViewerCommand.Parse(JsonSerializer.SerializeToUtf8Bytes(new { frame.type, frame.sequence, width = 1921, frame.height, frame.base64 })); });
            Reject(delegate { ViewerCommand.Parse(JsonSerializer.SerializeToUtf8Bytes(new { frame.type, sequence = 9007199254740992L, frame.width, frame.height, frame.base64 })); });
            Reject(delegate { ViewerCommand.Parse(JsonSerializer.SerializeToUtf8Bytes(new { frame.type, sequence = -1, frame.width, frame.height, frame.base64 })); });
            Reject(delegate { ViewerCommand.Parse(JsonSerializer.SerializeToUtf8Bytes(new { frame.type, frame.sequence, frame.width, frame.height, base64 = "broken" })); });
            Reject(delegate { ViewerCommand.Parse(JsonSerializer.SerializeToUtf8Bytes(new { frame.type, frame.sequence, frame.width, frame.height, base64 = Convert.ToBase64String(new byte[ViewerCommand.MaxJpegBytes + 1]) })); });
            jpeg[3] = 193; // Extended sequential uses the same dimensions.
            Assert(ViewerCommand.Parse(JsonSerializer.SerializeToUtf8Bytes(new { frame.type, frame.sequence, frame.width, frame.height, base64 = Convert.ToBase64String(jpeg) })).Width == 3);
            jpeg[6] = 15; // Refuse non-8-bit JPEG before decoding.
            Reject(delegate { ViewerCommand.Parse(JsonSerializer.SerializeToUtf8Bytes(new { frame.type, frame.sequence, frame.width, frame.height, base64 = Convert.ToBase64String(jpeg) })); });

            var lines = new ViewerLines(new MemoryStream(Bytes(Close + (char)13 + (char)10 + Close + (char)10 + Close)));
            Assert(ViewerCommand.Parse(lines.ReadLine()).Close);
            Assert(ViewerCommand.Parse(lines.ReadLine()).Close);
            Assert(lines.ReadLine() == null); // No trailing newline, never apply partial command.
            lines = new ViewerLines(new MemoryStream(new byte[ViewerCommand.MaxLineBytes + 1]));
            Reject(delegate { lines.ReadLine(); });
            string acrossBlocks = new string(' ', 65537) + Close;
            lines = new ViewerLines(new MemoryStream(Bytes(acrossBlocks + (char)10)));
            Assert(ViewerCommand.Parse(lines.ReadLine()).Close);

            var letterbox = ViewerGeometry.Fit(new Size(1600, 900), 640, 480);
            Assert(letterbox == new Rectangle(200, 0, 1200, 900));
            Assert(ViewerGeometry.Fraction(200, 200, 1200) == 0 && ViewerGeometry.Fraction(1399, 200, 1200) == 1);
            Assert(ViewerGeometry.Fraction(199, 200, 1200) == 0 && ViewerGeometry.Fraction(1400, 200, 1200) == 1);
            Assert(ViewerGeometry.Fit(new Size(400, 600), 1920, 1080) == new Rectangle(0, 187, 400, 225));
            Assert(ViewerGeometry.Fit(new Size(1, 1), 1920, 1080) == new Rectangle(0, 0, 1, 1));
            Assert(ViewerGeometry.Fit(Size.Empty, 1, 1) == Rectangle.Empty);

            Assert(ViewerKeys.Name(0x10, 0x00360000) == "ShiftRight");
            Assert(ViewerKeys.Name(0x11, 0x011d0000) == "ControlRight");
            Assert(ViewerKeys.Name(0x12, 0x00380000) == "AltLeft");
            Assert(ViewerKeys.Name(0x26, 0x01480000) == "ArrowUp");
            Assert(ViewerKeys.Name(0x68, 0x00480000) == null); // Numpad 8 is not ArrowUp.
            Assert(ViewerKeys.Name(0x41, 0x001e0000) == "KeyA");
            Assert(ViewerKeys.Name(0x30, 0x000b0000) == "Digit0");
            Assert(ViewerKeys.Name(0x71, 0x003c0000) == "F2");
            Assert(ViewerKeys.Name(0x1b, 0x00010000) == "Escape");
            Console.WriteLine("Windows viewer protocol, input and geometry checks: " + checks + " passed.");
            return 0;
        }
    }
}

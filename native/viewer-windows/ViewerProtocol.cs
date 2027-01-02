// Copyright (c) 2026 Desktop Link contributors. MIT; see ../../LICENSE.
using System;
using System.Drawing;
using System.IO;
using System.Text.Json;

namespace DesktopLink.Viewer {
    internal sealed class ViewerCommand {
        internal const int MaxJpegBytes = 2 * 1024 * 1024;
        internal const int MaxLineBytes = ((MaxJpegBytes + 2) / 3) * 4 + 256;
        internal const int MaxSide = 1920; // Matches the existing Desktop Link wire protocol.
        internal bool Close;
        internal long Sequence;
        internal int Width, Height;
        internal byte[] Jpeg;

        internal static ViewerCommand Parse(byte[] bytes) {
            using (var json = JsonDocument.Parse(bytes, new JsonDocumentOptions { MaxDepth = 3 })) {
                if (json.RootElement.ValueKind != JsonValueKind.Object) throw Invalid();
                var cmd = new ViewerCommand();
                int seen = 0;
                foreach (var field in json.RootElement.EnumerateObject()) {
                    int bit;
                    switch (field.Name) {
                    case "type":
                        bit = 1;
                        if (field.Value.ValueEquals("close")) cmd.Close = true;
                        else if (!field.Value.ValueEquals("frame")) throw Invalid();
                        break;
                    case "sequence":
                        bit = 2;
                        if (!field.Value.TryGetInt64(out cmd.Sequence) || cmd.Sequence < 0 || cmd.Sequence > 9007199254740991L) throw Invalid();
                        break;
                    case "width":
                        bit = 4;
                        if (!field.Value.TryGetInt32(out cmd.Width) || cmd.Width < 1 || cmd.Width > MaxSide) throw Invalid();
                        break;
                    case "height":
                        bit = 8;
                        if (!field.Value.TryGetInt32(out cmd.Height) || cmd.Height < 1 || cmd.Height > MaxSide) throw Invalid();
                        break;
                    case "base64":
                        bit = 16;
                        if (!field.Value.TryGetBytesFromBase64(out cmd.Jpeg) || cmd.Jpeg.Length > MaxJpegBytes) throw Invalid();
                        break;
                    default: throw Invalid();
                    }
                    if ((seen & bit) != 0) throw Invalid();
                    seen |= bit;
                }
                if (cmd.Close ? seen != 1 : seen != 31 || !HeaderMatches(cmd.Jpeg, cmd.Width, cmd.Height)) throw Invalid();
                return cmd;
            }
        }

        // Bound the declared JPEG size before giving the bytes to the OS decoder.
        static bool HeaderMatches(byte[] bytes, int width, int height) {
            if (bytes.Length < 16 || bytes[0] != 255 || bytes[1] != 216 || bytes[bytes.Length - 2] != 255 || bytes[bytes.Length - 1] != 217) return false;
            int p = 2;
            bool hasSize = false;
            while (p < bytes.Length - 1) {
                if (bytes[p++] != 255) return false;
                while (p < bytes.Length && bytes[p] == 255) p++;
                if (p >= bytes.Length - 2) return false;
                int marker = bytes[p++];
                if (marker == 0 || marker == 216 || marker == 217 || marker >= 208 && marker <= 215) return false;
                int length = bytes[p] * 256 + bytes[p + 1];
                if (length < 2 || length > bytes.Length - p) return false;
                if (marker == 218) return hasSize; // Start of scan.
                if (marker >= 192 && marker <= 207 && marker != 196 && marker != 200 && marker != 204) {
                    if ((marker != 192 && marker != 193 && marker != 194) || hasSize || length < 8) return false;
                    if (bytes[p + 2] != 8 || bytes[p + 3] * 256 + bytes[p + 4] != height || bytes[p + 5] * 256 + bytes[p + 6] != width) return false;
                    hasSize = true;
                }
                p += length;
            }
            return false;
        }

        internal static InvalidDataException Invalid() { return new InvalidDataException("Invalid desktop viewer command."); }
    }

    internal sealed class ViewerLines {
        readonly Stream input;
        readonly byte[] block = new byte[64 * 1024];
        int begin, end;

        internal ViewerLines(Stream input) { this.input = input; }
        internal byte[] ReadLine() {
            using (var line = new MemoryStream()) {
                for (;;) {
                    if (begin == end) {
                        end = input.Read(block, 0, block.Length);
                        begin = 0;
                        if (end == 0) return null; // Never interpret a partial line at EOF.
                    }
                    int lf = Array.IndexOf(block, (byte)10, begin, end - begin);
                    int count = (lf < 0 ? end : lf) - begin;
                    if (line.Length + count > ViewerCommand.MaxLineBytes) throw ViewerCommand.Invalid();
                    line.Write(block, begin, count);
                    begin += count;
                    if (lf >= 0) {
                        begin++;
                        return line.ToArray(); // JSON permits an optional trailing CR.
                    }
                }
            }
        }
    }

    internal static class ViewerGeometry {
        internal static Rectangle Fit(Size area, int width, int height) {
            if (area.Width < 1 || area.Height < 1 || width < 1 || height < 1) return Rectangle.Empty;
            double scale = Math.Min((double)area.Width / width, (double)area.Height / height);
            int w = Math.Max(1, (int)Math.Floor(scale * width));
            int h = Math.Max(1, (int)Math.Floor(scale * height));
            return new Rectangle((area.Width - w) / 2, (area.Height - h) / 2, w, h);
        }

        internal static double Fraction(int coordinate, int origin, int size) {
            return Math.Max(0, Math.Min(1, (double)(coordinate - origin) / Math.Max(1, size - 1)));
        }
    }

    internal static class ViewerKeys {
        // Physical scan codes, not the active keyboard layout or typed text.
        internal static string Name(int key, long data) {
            int scan = (int)((data >> 16) & 255);
            bool extended = (data & 0x01000000) != 0;
            if (key == 0x1b) return "Escape"; // Local stop only.
            if (key == 0x10 || key == 0xa0 || key == 0xa1) return scan == 0x36 || key == 0xa1 ? "ShiftRight" : "ShiftLeft";
            if (key == 0x11 || key == 0xa2 || key == 0xa3) return extended || key == 0xa3 ? "ControlRight" : "ControlLeft";
            if (key == 0x12 || key == 0xa4 || key == 0xa5) return extended || key == 0xa5 ? "AltRight" : "AltLeft";
            if (key == 0x5b) return "MetaLeft";
            if (key == 0x5c) return "MetaRight";
            if (extended) {
                switch (scan) {
                case 0x1c: return "Enter";
                case 0x47: return "Home";
                case 0x48: return "ArrowUp";
                case 0x49: return "PageUp";
                case 0x4b: return "ArrowLeft";
                case 0x4d: return "ArrowRight";
                case 0x4f: return "End";
                case 0x50: return "ArrowDown";
                case 0x51: return "PageDown";
                case 0x52: return "Insert";
                case 0x53: return "Delete";
                default: return null;
                }
            }
            if (scan >= 2 && scan <= 10) return "Digit" + (char)('0' + scan - 1);
            if (scan >= 0x3b && scan <= 0x44) return "F" + (scan - 0x3a);
            if (scan >= 0x10 && scan <= 0x19) return "Key" + "QWERTYUIOP"[scan - 0x10];
            if (scan >= 0x1e && scan <= 0x26) return "Key" + "ASDFGHJKL"[scan - 0x1e];
            if (scan >= 0x2c && scan <= 0x32) return "Key" + "ZXCVBNM"[scan - 0x2c];
            switch (scan) {
            case 0x0b: return "Digit0";
            case 0x0c: return "Minus";
            case 0x0d: return "Equal";
            case 0x0e: return "Backspace";
            case 0x0f: return "Tab";
            case 0x1a: return "BracketLeft";
            case 0x1b: return "BracketRight";
            case 0x1c: return "Enter";
            case 0x27: return "Semicolon";
            case 0x28: return "Quote";
            case 0x29: return "Backquote";
            case 0x2b: return "Backslash";
            case 0x33: return "Comma";
            case 0x34: return "Period";
            case 0x35: return "Slash";
            case 0x39: return "Space";
            case 0x3a: return "CapsLock";
            case 0x57: return "F11";
            case 0x58: return "F12";
            default: return null;
            }
        }
    }
}

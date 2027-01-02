// Copyright (c) 2026 Desktop Link contributors. MIT; see ../../LICENSE.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Collections;
using System.Reflection;

namespace DesktopLink {
    internal sealed class Failure : Exception {
        public readonly string Code;
        public Failure(string code, string message) : base(message) { Code = code; }
        public static Failure Invalid() { return new Failure("invalid_request", "Invalid or unsupported request fields"); }
    }
    // Small bounded JSON reader: rejects duplicate keys, nonfinite numbers, invalid
    // UTF-8, excessive nesting and trailing data. Never executes partial EOF lines.
    internal sealed class Json {
        string text; int at; int depth;
        Json(string text) { this.text = text; }
        public static object Parse(byte[] bytes) {
            var p = new Json(new UTF8Encoding(false, true).GetString(bytes));
            object v = p.Value(); p.White(); if (p.at != p.text.Length) throw Failure.Invalid(); return v;
        }
        void White() { while (at < text.Length && (text[at]==' '||text[at]=='\r'||text[at]=='\n'||text[at]=='\t')) at++; }
        char Take() { if (at >= text.Length) throw Failure.Invalid(); return text[at++]; }
        object Value() {
            White(); if (++depth > 16) throw Failure.Invalid();
            try {
                if (at >= text.Length) throw Failure.Invalid(); char c=text[at];
                if (c=='"') return String();
                if (c=='{') {
                    at++; var d=new Dictionary<string,object>(); White(); if (at<text.Length&&text[at]=='}') {at++;return d;}
                    do { White(); if (Take()!='"') throw Failure.Invalid(); at--; string k=String(); White(); if (Take()!=':'||d.ContainsKey(k)) throw Failure.Invalid(); d.Add(k,Value()); White(); c=Take(); if(c=='}')return d; if(c!=',')throw Failure.Invalid(); } while(true);
                }
                if(c=='[') { at++; var a=new List<object>(); White(); if(at<text.Length&&text[at]==']'){at++;return a;} do { a.Add(Value()); White(); c=Take(); if(c==']')return a; if(c!=',')throw Failure.Invalid(); }while(true); }
                foreach(string word in new[]{"true","false","null"}) if(text.Substring(at).StartsWith(word,StringComparison.Ordinal)){at+=word.Length;return word=="null"?null:(object)(word=="true");}
                int begin=at; if(c=='-')at++;
                if(at>=text.Length)throw Failure.Invalid();
                if(text[at]=='0')at++; else { if(text[at]<'1'||text[at]>'9')throw Failure.Invalid(); while(at<text.Length&&char.IsDigit(text[at])&&text[at]<128)at++; }
                if(at<text.Length&&text[at]=='.'){at++;int start=at;while(at<text.Length&&text[at]>='0'&&text[at]<='9')at++;if(start==at)throw Failure.Invalid();}
                if(at<text.Length&&(text[at]=='e'||text[at]=='E')){at++;if(at<text.Length&&(text[at]=='+'||text[at]=='-'))at++;int start=at;while(at<text.Length&&text[at]>='0'&&text[at]<='9')at++;if(start==at)throw Failure.Invalid();}
                double n; if(!double.TryParse(text.Substring(begin,at-begin),NumberStyles.Float,CultureInfo.InvariantCulture,out n)||double.IsNaN(n)||double.IsInfinity(n))throw Failure.Invalid(); return n;
            } finally {depth--;}
        }
        string String() {
            if(Take()!='"')throw Failure.Invalid();var b=new StringBuilder();
            while(true){char c=Take();if(c=='"'){string s=b.ToString();new UTF8Encoding(false,true).GetBytes(s);return s;}if(c<32)throw Failure.Invalid();
                if(c=='\\'){c=Take();switch(c){case '"':case '\\':case '/':b.Append(c);break;case 'b':b.Append('\b');break;case 'f':b.Append('\f');break;case 'n':b.Append('\n');break;case 'r':b.Append('\r');break;case 't':b.Append('\t');break;case 'u':int n;if(at+4>text.Length||!int.TryParse(text.Substring(at,4),NumberStyles.HexNumber,CultureInfo.InvariantCulture,out n))throw Failure.Invalid();b.Append((char)n);at+=4;break;default:throw Failure.Invalid();}}
                else b.Append(c);
            }
        }
        public static string Encode(object value) { var b=new StringBuilder();EncodeValue(b,value,0);if(b.Length>4*1024*1024)throw Failure.Invalid();return b.ToString(); }
        static void Quote(StringBuilder b,string s){b.Append('"');foreach(char c in s){if(c=='"'||c=='\\'){b.Append('\\');b.Append(c);}else if(c<32){b.Append("\\u");b.Append(((int)c).ToString("x4"));}else b.Append(c);}b.Append('"');}
        static void EncodeValue(StringBuilder b,object v,int depth){
            if(depth>16)throw Failure.Invalid();if(v==null){b.Append("null");return;}if(v is string){Quote(b,(string)v);return;}if(v is bool){b.Append((bool)v?"true":"false");return;}
            if(v is byte||v is ushort||v is int||v is uint||v is long||v is ulong||v is double){b.Append(Convert.ToString(v,CultureInfo.InvariantCulture));return;}
            var dictionary=v as IDictionary;if(dictionary!=null){b.Append('{');bool first=true;foreach(DictionaryEntry entry in dictionary){if(!first)b.Append(',');first=false;Quote(b,(string)entry.Key);b.Append(':');EncodeValue(b,entry.Value,depth+1);}b.Append('}');return;}
            var list=v as IEnumerable;if(list!=null){b.Append('[');bool first=true;foreach(object item in list){if(!first)b.Append(',');first=false;EncodeValue(b,item,depth+1);}b.Append(']');return;}
            b.Append('{');bool initial=true;foreach(PropertyInfo p in v.GetType().GetProperties(BindingFlags.Instance|BindingFlags.Public)){if(!initial)b.Append(',');initial=false;Quote(b,p.Name);b.Append(':');EncodeValue(b,p.GetValue(v,null),depth+1);}b.Append('}');
        }
    }
    internal sealed class Request {
        public string Id, Method; public Dictionary<string,object> Params;
        public static Request Parse(byte[] line) {
            var d=Json.Parse(line) as Dictionary<string,object>; Fields(d,new[]{"id","method","params"});
            string id=Text(d,"id",128),method=Text(d,"method",128);
            if(!new HashSet<string>{"status","sources","start","stop","input","releaseAll","shutdown","forget","restore"}.Contains(method))throw Failure.Invalid();
            var p=d["params"] as Dictionary<string,object>;if(p==null)throw Failure.Invalid();return new Request{Id=id,Method=method,Params=p};
        }
        public static void Fields(Dictionary<string,object> d,string[] required,params string[] optional) {
            if(d==null)throw Failure.Invalid();var keys=new HashSet<string>(required);keys.UnionWith(optional);
            foreach(string k in required)if(!d.ContainsKey(k))throw Failure.Invalid();foreach(string k in d.Keys)if(!keys.Contains(k))throw Failure.Invalid();
        }
        public static string Text(Dictionary<string,object> d,string key,int maximum) {
            object v; if(!d.TryGetValue(key,out v)||!(v is string))throw Failure.Invalid();string s=(string)v;
            if(s.Length==0||Encoding.UTF8.GetByteCount(s)>maximum)throw Failure.Invalid();foreach(char c in s)if(char.IsControl(c)||c=='\u2028'||c=='\u2029')throw Failure.Invalid();return s;
        }
        public static double Number(Dictionary<string,object> d,string k,double min,double max) { object v;if(!d.TryGetValue(k,out v)||!(v is double))throw Failure.Invalid();double n=(double)v;if(n<min||n>max||double.IsNaN(n)||double.IsInfinity(n))throw Failure.Invalid();return n; }
        public static bool Boolean(Dictionary<string,object> d,string k) { object v;if(!d.TryGetValue(k,out v)||!(v is bool))throw Failure.Invalid();return (bool)v; }
    }
    internal sealed class StartOptions {
        public string DisplayId, PeerName, Fingerprint, DirectId, RemoteId; public bool Resume; public int Fps=8, MaxWidth=1280; public bool Control;
        public bool Permanent;
        public string Owner,PeerId;
        public Dictionary<string,object> Source;
        public static string OwnerKey(Dictionary<string,object> p){
            var key=Request.Text(p,"owner",64);
            if(key.Length!=64||!System.Text.RegularExpressions.Regex.IsMatch(key,"^[A-F0-9]+$"))throw Failure.Invalid();
            return key;
        }
        public static StartOptions Parse(Dictionary<string,object> p) {
            Request.Fields(p,new[]{"displayId"},"fps","maxWidth","control","peerName","peerFingerprint","directId","remoteId","resume","permanent","owner","peerId","source");
            var o=new StartOptions { DisplayId=Request.Text(p,"displayId",128) };uint id;
            if(!uint.TryParse(o.DisplayId,NumberStyles.None,CultureInfo.InvariantCulture,out id)||id.ToString(CultureInfo.InvariantCulture)!=o.DisplayId)throw Failure.Invalid();
            if(p.ContainsKey("fps"))o.Fps=Integer(p,"fps",15);if(p.ContainsKey("maxWidth"))o.MaxWidth=Integer(p,"maxWidth",1920);
            if(p.ContainsKey("control"))o.Control=Request.Boolean(p,"control");
            o.PeerName=p.ContainsKey("peerName")?Request.Text(p,"peerName",128):"Unknown (claimed)";
            o.Fingerprint=p.ContainsKey("peerFingerprint")?Request.Text(p,"peerFingerprint",256):"NOT PROVIDED";
            if(p.ContainsKey("directId")||p.ContainsKey("remoteId")||p.ContainsKey("resume")){
                Guid idValue;
                o.DirectId=Request.Text(p,"directId",36);o.RemoteId=Request.Text(p,"remoteId",256);o.Resume=Request.Boolean(p,"resume");
                if(!Guid.TryParseExact(o.DirectId,"D",out idValue)||!p.ContainsKey("peerFingerprint"))throw Failure.Invalid();
            }
            if(p.ContainsKey("permanent")||p.ContainsKey("owner")||p.ContainsKey("peerId")||p.ContainsKey("source")){
                if(o.DirectId==null||!Request.Boolean(p,"permanent")||!p.ContainsKey("source"))throw Failure.Invalid();
                o.Permanent=true;o.Owner=OwnerKey(p);o.PeerId=Request.Text(p,"peerId",128);
                o.Source=p["source"] as Dictionary<string,object>;
                Request.Fields(o.Source,new[]{"id","name","width","height"});
                if(Request.Text(o.Source,"id",128)!=o.DisplayId)throw Failure.Invalid();
                Request.Text(o.Source,"name",512);Integer(o.Source,"width",16384);Integer(o.Source,"height",16384);
            }
            return o;
        }
        static int Integer(Dictionary<string,object> p,string k,int max){double v=Request.Number(p,k,1,max);if(v!=Math.Floor(v))throw Failure.Invalid();return (int)v;}
    }
    internal sealed class InputEvent {
        public string Type, Code, Button; public bool Down; public double X,Y,Dx,Dy;
        public static InputEvent Parse(Dictionary<string,object> p) {
            string t=Request.Text(p,"type",16);var e=new InputEvent{Type=t};
            switch(t){
                case "heartbeat":Request.Fields(p,new[]{"type"});return e;
                case "move":Request.Fields(p,new[]{"type","x","y"});break;
                case "button":Request.Fields(p,new[]{"type","button","down","x","y"});e.Button=Request.Text(p,"button",8);if(e.Button!="left"&&e.Button!="right")throw Failure.Invalid();e.Down=Request.Boolean(p,"down");break;
                case "scroll":Request.Fields(p,new[]{"type","dx","dy","x","y"});e.Dx=Request.Number(p,"dx",-10000,10000);e.Dy=Request.Number(p,"dy",-10000,10000);break;
                case "key":Request.Fields(p,new[]{"type","code","down"});e.Code=Request.Text(p,"code",32);if(!KeyMap.Codes.ContainsKey(e.Code))throw Failure.Invalid();e.Down=Request.Boolean(p,"down");return e;
                default:throw Failure.Invalid();
            }
            e.X=Request.Number(p,"x",0,1);e.Y=Request.Number(p,"y",0,1);return e;
        }
    }
    internal sealed class Lines {
        public const int Maximum=65536; readonly List<byte> bytes=new List<byte>(); bool discard;
        public void Consume(byte[] chunk,int count,Action<byte[]> line,Action oversized) {
            for(int i=0;i<count;i++){byte b=chunk[i];if(b==10){if(!discard){if(bytes.Count>0&&bytes[bytes.Count-1]==13)bytes.RemoveAt(bytes.Count-1);line(bytes.ToArray());}bytes.Clear();discard=false;}
                else if(!discard){if(bytes.Count==Maximum){bytes.Clear();discard=true;oversized();}else bytes.Add(b);}}
        }
    }
    internal struct Bounds { public int X,Y,Width,Height; public Bounds(int x,int y,int width,int height){X=x;Y=y;Width=width;Height=height;} }
    internal static class Geometry {
        public static int[] Fit(int w,int h,int maxWidth){if(w<1||h<1)throw Failure.Invalid();double scale=Math.Min(1,Math.Min((double)maxWidth/w,1920.0/h));return new[]{Math.Max(1,(int)Math.Floor(w*scale)),Math.Max(1,(int)Math.Floor(h*scale))};}
        // Both bounds are physical virtual-desktop pixels from a PerMonitorV2
        // process, NOT resized JPEG pixels or DPI-virtualized WinForms positions.
        public static int[] Absolute(double x,double y,Bounds display,Bounds desktop){
            if(x<0||x>1||y<0||y>1||double.IsNaN(x)||double.IsNaN(y)||display.Width<1||display.Height<1||desktop.Width<2||desktop.Height<2)throw Failure.Invalid();
            double px=display.X+x*(display.Width-1),py=display.Y+y*(display.Height-1);
            if(px<desktop.X||py<desktop.Y||px>desktop.X+desktop.Width-1||py>desktop.Y+desktop.Height-1)throw Failure.Invalid();
            return new[]{(int)Math.Round((px-desktop.X)*65535/(desktop.Width-1)),(int)Math.Round((py-desktop.Y)*65535/(desktop.Height-1))};
        }
    }
    internal static class KeyMap {
        public static readonly Dictionary<string,ushort> Codes=Create();
        static Dictionary<string,ushort> Create(){var d=new Dictionary<string,ushort>();
            string letters="ABCDEFGHIJKLMNOPQRSTUVWXYZ";ushort[] scans={0x1e,0x30,0x2e,0x20,0x12,0x21,0x22,0x23,0x17,0x24,0x25,0x26,0x32,0x31,0x18,0x19,0x10,0x13,0x1f,0x14,0x16,0x2f,0x11,0x2d,0x15,0x2c};
            for(int i=0;i<26;i++)d.Add("Key"+letters[i],scans[i]);for(int i=1;i<=9;i++)d.Add("Digit"+i,(ushort)(i+1));d.Add("Digit0",0x0b);
            for(int i=1;i<=10;i++)d.Add("F"+i,(ushort)(0x3a+i));d.Add("F11",0x57);d.Add("F12",0x58);
            string[] names={"Enter","Escape","Tab","Space","Backspace","CapsLock","ShiftLeft","ShiftRight","ControlLeft","ControlRight","AltLeft","AltRight","MetaLeft","MetaRight","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Home","End","PageUp","PageDown","Insert","Delete","Minus","Equal","BracketLeft","BracketRight","Backslash","Semicolon","Quote","Backquote","Comma","Period","Slash"};
            ushort[] codes={0x1c,0x01,0x0f,0x39,0x0e,0x3a,0x2a,0x36,0x1d,0xe01d,0x38,0xe038,0xe05b,0xe05c,0xe048,0xe050,0xe04b,0xe04d,0xe047,0xe04f,0xe049,0xe051,0xe052,0xe053,0x0c,0x0d,0x1a,0x1b,0x2b,0x27,0x28,0x29,0x33,0x34,0x35};
            for(int i=0;i<names.Length;i++)d.Add(names[i],codes[i]);return d;
        }
    }
}

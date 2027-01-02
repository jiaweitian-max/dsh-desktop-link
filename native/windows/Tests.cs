// Pure tests: intentionally compiled WITHOUT WindowsDesktop, LocalUI or Main.
using System;
using System.Collections.Generic;
using System.Text;
namespace DesktopLink {
    internal sealed class FakeDesktop : IDesktop {
        public Bounds B=new Bounds(-1920,-300,1920,1080);public bool Allowed=true;public int Reads,Releases;
        public List<InputEvent> Events=new List<InputEvent>();public HeldInput Held;
        public FakeDesktop(){Held=new HeldInput(e=>Events.Add(e));}
        public object[] Sources(){return new object[0];}public Bounds Display(string id){if(id!="1")throw Failure.Invalid();return B;}
        public Bounds VirtualDesktop(){return new Bounds(-1920,-300,3840,1380);}
        public void Check(bool control){if(!Allowed)throw new Failure("desktop_unavailable","fake");}
        public void Inject(InputEvent e,Bounds b,Bounds d){Held.Inject(e);}public void ReleaseAll(){Releases++;Held.ReleaseAll();}
        public byte[] Capture(Bounds b,int w,int h){Reads++;return new byte[]{255,216,0,255,217};}
    }
    internal sealed class FakeUI : ILocalUI {
        public Action<bool> Decision;public Action Stop;public int Prompts,Indicators;public bool FailIndicator;
        public int Locks;public void Acquire(){Locks++;}
        public void Confirm(StartOptions o,Action<bool> done){Prompts++;Decision=done;}
        public void Cancel(){var d=Decision;Decision=null;if(d!=null)d(false);}
        public void ShowSharing(StartOptions o,Action stop){if(FailIndicator)throw Failure.Invalid();Indicators++;Stop=stop;}
        public void HideSharing(){Indicators=0;}
        public void Approve(){var d=Decision;Decision=null;d(true);}
    }
    internal sealed class FakeOutput : IOutput {
        public List<string> Errors=new List<string>();public int Frames;public string Reason;public int Epoch;
        public void Reply(string id,object value){}public void Error(string id,Failure e){Errors.Add(e.Code);}
        public void Stopped(string reason){Reason=reason;}public void Session(int e){Epoch=e;}
        public void Frame(int e,long seq,int w,int h,byte[] jpeg){if(e==Epoch)Frames++;}
    }
    internal sealed class FakeStore : IGrantStore {
        public byte[] Record;
        public string Owner;
        public byte[] Read(string owner){return owner==Owner?Record:null;}
        public void Save(string owner,byte[] record){Owner=owner;Record=record;}
        public void Forget(string owner){if(owner==Owner)Record=null;}
    }
    internal static class Tests {
        static int checks;static void Assert(bool b){checks++;if(!b)throw new Exception("Pure assertion failed: "+checks);}
        static byte[] Bytes(string text){return Encoding.UTF8.GetBytes(text);}
        static void Reject(Action a){bool rejected=false;try{a();}catch{rejected=true;}Assert(rejected);}
        static string Call(string method,string p){return "{\"id\":\"t\",\"method\":\""+method+"\",\"params\":"+p+"}";}
        public static int Main(){try{
            Request.Parse(Bytes(Call("status","{}")));
            var click=new PointerClickGate();Assert(!click.Release(true,true));click.Press(true,false);Assert(!click.Release(true,true));click.Press(false,true);Assert(!click.Release(true,true));click.Press(true,true);Assert(!click.Release(true,false));click.Press(true,true);click.Cancel();Assert(!click.Release(true,true));click.Press(true,true);Assert(click.Release(true,true));Assert(!click.Release(true,true));
            foreach(string raw in new[]{"{}",Call("exec","{}"),"{\"id\":\"a\",\"id\":\"b\",\"method\":\"status\",\"params\":{}}",Call("status","[]"),Call("status","{}")+"junk",Call("status","{\"x\":1e999}")})Reject(()=>Request.Parse(Bytes(raw)));
            foreach(string p in new[]{"{\"displayId\":\"01\"}","{\"displayId\":\"1\",\"control\":1}","{\"displayId\":\"1\",\"fps\":16}","{\"displayId\":\"1\",\"maxWidth\":1921}","{\"displayId\":\"1\",\"fps\":0}","{\"displayId\":\"1\",\"peerName\":\"bad\\nname\"}","{\"displayId\":\"1\",\"approve\":true}"})Reject(()=>StartOptions.Parse(Request.Parse(Bytes(Call("start",p))).Params));
            foreach(string p in new[]{"{\"type\":\"move\",\"x\":true,\"y\":0}","{\"type\":\"move\",\"x\":-0.1,\"y\":0}","{\"type\":\"key\",\"code\":\"65\",\"down\":true}","{\"type\":\"key\",\"code\":\"KeyA\",\"down\":1}","{\"type\":\"heartbeat\",\"grant\":true}"})Reject(()=>InputEvent.Parse(Request.Parse(Bytes(Call("input",p))).Params));
            Reject(()=>Json.Parse(new byte[]{0xff}));Reject(()=>Json.Parse(Bytes("\"\\ud800\"")));Reject(()=>Json.Parse(Bytes("[[[[[[[[[[[[[[[[[0]]]]]]]]]]]]]]]]]")));
            var lines=new Lines();int emitted=0,oversized=0;byte[] large=Bytes(new string('x',65537)+"\n"+Call("status","{}")+"\npartial");lines.Consume(large,large.Length,b=>{emitted++;Request.Parse(b);},()=>oversized++);Assert(emitted==1&&oversized==1);
            var v=new Bounds(-1920,-300,3840,1380);var d=new Bounds(-1920,-300,1920,1080);int[] a=Geometry.Absolute(0,0,d,v),b1=Geometry.Absolute(1,1,d,v);Assert(a[0]==0&&a[1]==0);Assert(b1[0]<32768&&b1[1]>50000);int[] end=Geometry.Absolute(1,1,v,v);Assert(end[0]==65535&&end[1]==65535);
            var portrait=Geometry.Fit(2160,3840,1280);Assert(portrait[0]==1080&&portrait[1]==1920);Assert(KeyMap.Codes.Count==83);Assert(KeyMap.Codes["ControlRight"]==0xe01d);
            var desktop=new FakeDesktop();var ui=new FakeUI();var output=new FakeOutput();double time=0;var e=new Engine(desktop,ui,output,()=>time);
            e.Receive(Bytes(Call("input","{\"type\":\"heartbeat\"}")));Assert(output.Errors.Contains("capture_not_active"));
            e.Receive(Bytes(Call("start","{\"displayId\":\"1\"}")));e.Tick();Assert(ui.Prompts==1&&desktop.Reads==0&&!e.Capturing);
            e.Receive(Bytes(Call("stop","{}")));Assert(!e.Capturing&&desktop.Reads==0&&output.Errors.Contains("local_consent_denied"));
            e.Receive(Bytes(Call("start","{\"displayId\":\"1\"}")));ui.Approve();Assert(e.Capturing&&ui.Indicators==1);e.Tick();Assert(desktop.Reads==1&&output.Frames==1);
            e.Receive(Bytes(Call("input","{\"type\":\"key\",\"code\":\"KeyA\",\"down\":true}")));Assert(desktop.Events.Count==0&&output.Errors.Contains("control_not_granted"));
            time=4;e.Receive(Bytes(Call("input","{\"type\":\"heartbeat\"}")));time=8;e.Tick();Assert(e.Capturing);time=9;e.Tick();Assert(!e.Capturing&&ui.Indicators==0);
            time=10;e.Receive(Bytes(Call("start","{\"displayId\":\"1\",\"control\":true}")));ui.Approve();
            string down=Call("input","{\"type\":\"key\",\"code\":\"KeyA\",\"down\":true}");e.Receive(Bytes(down));e.Receive(Bytes(down));Assert(desktop.Events.Count==1);
            e.Receive(Bytes(Call("input","{\"type\":\"button\",\"button\":\"left\",\"down\":true,\"x\":0.5,\"y\":0.5}")));time=15;e.Tick();Assert(!e.Capturing&&desktop.Events.Count==4&&!desktop.Events[2].Down&&!desktop.Events[3].Down);
            e.Receive(Bytes(Call("input","{\"type\":\"heartbeat\"}")));Assert(!e.Capturing);
            foreach(string reason in new[]{"local_stop","stdin_eof","stdin_error","shutdown","stdout_closed","signal","connection_lost"}){time+=10;e.Receive(Bytes(Call("start","{\"displayId\":\"1\",\"control\":true}")));ui.Approve();e.Receive(Bytes(down));int n=desktop.Events.Count;e.Stop(reason);Assert(!e.Capturing&&ui.Indicators==0&&desktop.Events.Count==n+1&&!desktop.Events[n].Down);}
            time+=10;e.Receive(Bytes(Call("start","{\"displayId\":\"1\",\"control\":true}")));ui.Approve();e.Receive(Bytes(down));desktop.Allowed=false;e.Tick();Assert(!e.Capturing);desktop.Allowed=true;
            e.Receive(Bytes(Call("start","{\"displayId\":\"1\"}")));desktop.B=new Bounds(0,0,100,100);ui.Approve();Assert(!e.Capturing);ui.FailIndicator=true;e.Receive(Bytes(Call("start","{\"displayId\":\"1\"}")));ui.Approve();Assert(!e.Capturing);ui.FailIndicator=false;
            // An in-flight capture cannot leak a frame into a later role/session.
            Action worker=null,complete=null;var ed=new Engine(desktop,ui,output,()=>time,a2=>worker=a2,a2=>complete=a2);ed.Receive(Bytes(Call("start","{\"displayId\":\"1\"}")));ui.Approve();int frames=output.Frames;ed.Tick();ed.Stop("role_switch");worker();complete();Assert(output.Frames==frames);
            string first="{\"displayId\":\"1\",\"peerFingerprint\":\"fingerprint\",\"remoteId\":\"device\",\"directId\":\"9710e416-401c-4529-952b-fb6d893478c0\",\"resume\":false}";
            string again=first.Replace("false","true");
            Action<string> start=p=>e.Receive(Bytes(Call("start",p)));
            Action endSession=()=>e.Receive(Bytes(Call("stop","{}")));
            start(again);Assert(!e.Capturing);
            start(first);ui.Cancel();start(again);Assert(!e.Capturing);
            start(first);ui.Approve();Assert(e.Capturing);endSession();
            int prompts=ui.Prompts,locks=ui.Locks;
            start(again);Assert(e.Capturing&&ui.Prompts==prompts&&ui.Locks==locks+1&&ui.Indicators==1);
            ui.Stop();start(again);Assert(!e.Capturing);
            foreach(string bad in new[]{again.Replace("device","other"),again.Replace("fingerprint","other"),again.Replace("9710","9700"),again.Replace("{","{\"control\":true,")}){
                start(first);ui.Approve();endSession();start(bad);Assert(!e.Capturing);
            }
            start(first);ui.Approve();endSession();desktop.B=new Bounds(0,0,200,100);start(again);Assert(!e.Capturing);
            start(first);ui.Approve();endSession();time+=28800;start(again);Assert(!e.Capturing);
            start(first);ui.Approve();e.Receive(Bytes(Call("forget","{}")));start(again);Assert(!e.Capturing);
            start(first);ui.Approve();endSession();time+=28799;start(again);Assert(e.Capturing);time+=1;e.Tick();Assert(!e.Capturing);
            var store=new FakeStore();
            var owner=new string('A',64);
            string persist=first.Replace("{","{\"permanent\":true,\"owner\":\""+owner+"\",\"peerId\":\"p\",\"source\":{\"id\":\"1\",\"name\":\"screen\",\"width\":200,\"height\":100},");
            string reconnect=persist.Replace("false","true");
            Func<Engine> boot=()=>new Engine(desktop,ui,output,()=>time,null,null,store);
            e=boot();start(reconnect);Assert(!e.Capturing&&store.Record==null);
            start(persist);ui.Cancel();Assert(store.Record==null);
            start(persist);ui.Approve();Assert(e.Capturing&&store.Record!=null);
            e.Terminate("shutdown");time+=365*86400;
            e=boot();prompts=ui.Prompts;
            e.Receive(Bytes(Call("restore","{\"owner\":\""+owner+"\"}")));Assert(!e.Capturing&&ui.Prompts==prompts);
            start(reconnect);Assert(e.Capturing&&ui.Prompts==prompts&&ui.Indicators==1);endSession();
            foreach(string bad in new[]{reconnect.Replace(owner,new string('B',64)),reconnect.Replace("device","other"),reconnect.Replace("fingerprint","foreign"),reconnect.Replace("\"p\"","\"q\""),reconnect.Replace("screen","changed"),reconnect.Replace("\"permanent\"","\"control\":true,\"permanent\"")}){
                start(bad);Assert(!e.Capturing&&ui.Prompts==prompts);
            }
            start(reconnect);Assert(e.Capturing);ui.Stop();Assert(store.Record==null&&!e.Capturing);
            e=boot();start(reconnect);Assert(!e.Capturing);
            start(persist);ui.Approve();endSession();e=boot();
            e.Receive(Bytes(Call("forget","{\"owner\":\""+owner+"\"}")));Assert(store.Record==null);
            start(reconnect);Assert(!e.Capturing);
            Console.WriteLine("Windows pure protocol/geometry/permission/lease/release/lifecycle tests: "+checks+" assertions passed; NO Win32 capture/input/UI compiled into this test.");return 0;
        }catch(Exception error){Console.Error.WriteLine(error.Message);return 1;}}
    }
}

// Copyright (c) 2026 Desktop Link contributors. MIT.
using System;
using System.Collections.Generic;
using System.Diagnostics;

namespace DesktopLink {
    internal interface IGrantStore {
        byte[] Read(string owner);
        void Save(string owner,byte[] record);
        void Forget(string owner);
    }
    internal interface IDesktop {
        object[] Sources(); Bounds Display(string id); Bounds VirtualDesktop();
        void Check(bool control); void Inject(InputEvent input,Bounds display,Bounds desktop);
        void ReleaseAll(); byte[] Capture(Bounds display,int width,int height);
    }
    internal interface ILocalUI {
        void Acquire(); void Confirm(StartOptions options,Action<bool> completion); void Cancel();
        void ShowSharing(StartOptions options,Action stop); void HideSharing();
    }
    internal interface IOutput {
        void Reply(string id,object value); void Error(string id,Failure error);
        void Stopped(string reason); void Session(int epoch);
        void Frame(int epoch,long sequence,int width,int height,byte[] jpeg);
    }
    // All state changes are serialized by the caller's UI dispatcher. Tests use
    // only fakes; no command-line switch can auto-approve or replace the desktop.
    internal sealed class Engine {
        readonly IDesktop desktop; readonly ILocalUI ui; readonly IOutput output; readonly Func<double> now;
        readonly Action<Action> work,post; bool captureBusy;
        public Action Quit=delegate{};
        StartOptions options; Request starting; Bounds selected; volatile int epoch; long sequence;
        readonly IGrantStore store;
        StartOptions grant; Bounds grantedDisplay; double expires;
        object Restore(string owner){
            if(store==null)throw Failure.Invalid();
            var raw=store.Read(owner);
            if(raw==null)return null;
            var record=Json.Parse(raw) as Dictionary<string,object>;
            Request.Fields(record,new[]{"options","x","y","w","h"});
            var saved=StartOptions.Parse(record["options"] as Dictionary<string,object>);
            if(!saved.Permanent||saved.Resume||saved.Owner!=owner)throw Failure.Invalid();
            grantedDisplay=new Bounds((int)Request.Number(record,"x",int.MinValue,int.MaxValue),
              (int)Request.Number(record,"y",int.MinValue,int.MaxValue),(int)Request.Number(record,"w",1,16384),(int)Request.Number(record,"h",1,16384));
            grant=saved;
            return new{directId=saved.DirectId,remoteId=saved.RemoteId,peerId=saved.PeerId,peerFingerprint=saved.Fingerprint,source=saved.Source,control=saved.Control};
        }
        bool Permitted(StartOptions o){
            return grant!=null&&grant.Permanent==o.Permanent&&
                (o.Permanent?(grant.Owner==o.Owner&&grant.PeerId==o.PeerId&&Json.Encode(o.Source)==Json.Encode(grant.Source)):now()<expires)&&o.DirectId==grant.DirectId&&o.RemoteId==grant.RemoteId&&
                o.Fingerprint==grant.Fingerprint&&o.DisplayId==grant.DisplayId&&(!o.Control||grant.Control)&&Same(selected,grantedDisplay);
        }
        double deadline,nextFrame; volatile bool active,quitting;
        public bool Capturing {get{return active;}}
        public Engine(IDesktop desktop,ILocalUI ui,IOutput output,Func<double> now,Action<Action> work=null,Action<Action> post=null,IGrantStore store=null){this.store=store;this.desktop=desktop;this.ui=ui;this.output=output;this.now=now;this.work=work??(a=>a());this.post=post??(a=>a());}
        public void Receive(byte[] line) {
            Request r=null;
            try {
                r=Request.Parse(line);if(quitting)throw new Failure("shutting_down","Helper is shutting down");
                switch(r.Method){
                    case "status":Request.Fields(r.Params,new string[0]);bool allowed=true;try{desktop.Check(false);}catch{allowed=false;}
                        output.Reply(r.Id,new{platform="win32",screenRecording=allowed,accessibility=allowed,capturing=active,captureApi="GDI BitBlt",inputApi="SendInput",directAccess=true,permanentAccess=store!=null,permissionModel="local-consent-with-optional-reconnect",secureDesktop=false});break;
                    case "restore":
                        Request.Fields(r.Params,new[]{"owner"});
                        if(options!=null)throw Failure.Invalid();
                        output.Reply(r.Id,Restore(StartOptions.OwnerKey(r.Params)));break;
                    case "forget":
                        Request.Fields(r.Params,new string[0],"owner");
                        if(options!=null&&options.DirectId!=null)Stop("revoked");
                        grant=null;
                        if(r.Params.ContainsKey("owner"))store.Forget(StartOptions.OwnerKey(r.Params));
                        output.Reply(r.Id,null);break;
                    case "sources":Request.Fields(r.Params,new string[0]);output.Reply(r.Id,desktop.Sources());break;
                    case "start":Start(r);break;
                    case "input":Accept(InputEvent.Parse(r.Params));output.Reply(r.Id,null);break;
                    case "releaseAll":Request.Fields(r.Params,new string[0]);desktop.ReleaseAll();output.Reply(r.Id,null);break;
                    case "stop":Request.Fields(r.Params,new string[0]);Stop("requested");output.Reply(r.Id,null);break;
                    case "shutdown":Request.Fields(r.Params,new string[0]);Terminate("shutdown");output.Reply(r.Id,null);Quit();break;
                }
            } catch(Failure e){output.Error(r==null?"":r.Id,e);}
              catch {output.Error(r==null?"":r.Id,new Failure("native_error","Native operation failed"));if(active)Stop("native_error");}
        }
        void Start(Request r) {
            var o=StartOptions.Parse(r.Params);
            if(o.Permanent&&store==null)throw Failure.Invalid();
            if(options!=null)throw new Failure("busy","One local desktop session is already starting or active");
            desktop.Check(o.Control);selected=desktop.Display(o.DisplayId);options=o;starting=r;int current=++epoch;
            try{
              ui.Acquire();
              if(o.Permanent){
                  if((int)(double)o.Source["width"]!=selected.Width||(int)(double)o.Source["height"]!=selected.Height)throw Failure.Invalid();
                  if(o.Resume&&Restore(o.Owner)==null){Stop("grant_invalid");return;}
              }
              Action<bool> begin=approved=>{
                if(current!=epoch||starting!=r||quitting)return;
                if(!approved){Stop("cancelled");return;}
                try {
                    desktop.Check(o.Control);Bounds b=desktop.Display(o.DisplayId);
                    if(!Same(b,selected))throw new Failure("display_changed","Display geometry changed during local approval; request again");
                    ui.ShowSharing(o,()=>Stop("local_stop"));
                    if(o.Permanent&&!o.Resume){
                        var record=new{options=r.Params,x=b.X,y=b.Y,w=b.Width,h=b.Height};
                        store.Save(o.Owner,System.Text.Encoding.UTF8.GetBytes(Json.Encode(record)));
                    }
                    if(o.DirectId!=null&&!o.Resume){grant=o;grantedDisplay=b;expires=now()+8*3600;}
                    active=true;starting=null;sequence=0;deadline=now()+5;nextFrame=now();output.Session(epoch);output.Reply(r.Id,null);
                }catch(Failure e){starting=null;output.Error(r.Id,e);Stop("start_failed");}
                 catch{starting=null;output.Error(r.Id,new Failure("start_failed","Cannot establish a visible sharing indicator"));Stop("start_failed");}
              };
              if(!o.Resume)ui.Confirm(o,begin);
              else if(Permitted(o))begin(true);
              else Stop("grant_invalid");
            }catch{Stop("start_failed");throw;}
        }
        static bool Same(Bounds a,Bounds b){return a.X==b.X&&a.Y==b.Y&&a.Width==b.Width&&a.Height==b.Height;}
        void CheckLease(){
            if(!active)throw new Failure("capture_not_active","Input requires a current locally approved capture");
            if(options.DirectId!=null&&!Permitted(options)){Stop("grant_expired");throw new Failure("lease_expired","Direct permission expired");}
            if(now()>=deadline){Stop("heartbeat_timeout");throw new Failure("lease_expired","Capture heartbeat lease expired");}
            try{desktop.Check(options.Control);if(!Same(selected,desktop.Display(options.DisplayId)))throw new Failure("display_changed","Display topology changed; new local approval required");}
            catch{Stop("desktop_unavailable");throw;}
        }
        void Accept(InputEvent e){CheckLease();if(e.Type=="heartbeat"){deadline=now()+5;return;}
            if(!options.Control)throw new Failure("control_not_granted","View-only sharing cannot inject keyboard or mouse input");
            try{desktop.Inject(e,selected,desktop.VirtualDesktop());}catch{Stop("input_failed");throw;}
        }
        public void Tick(){
            if(starting!=null)return;
            if(!active)return;
            try{CheckLease();double time=now();if(time<nextFrame)return;nextFrame=time+1.0/options.Fps;
                if(captureBusy)return;
                int[] size=Geometry.Fit(selected.Width,selected.Height,options.MaxWidth);Bounds bounds=selected;int current=epoch;captureBusy=true;
                work(()=>{byte[] jpeg=null;bool failed=false;
                    try{if(!active||epoch!=current)throw new Failure("cancelled","Capture lease already revoked");jpeg=desktop.Capture(bounds,size[0],size[1]);if(jpeg.Length<4||jpeg.Length>2*1024*1024||jpeg[0]!=255||jpeg[1]!=216||jpeg[jpeg.Length-2]!=255||jpeg[jpeg.Length-1]!=217)failed=true;}catch{failed=true;}
                    post(()=>{captureBusy=false;if(!active||epoch!=current)return;if(failed){Stop("capture_error");return;}try{CheckLease();output.Frame(current,++sequence,size[0],size[1],jpeg);}catch{Stop("capture_error");}});
                });
            }catch{Stop("capture_error");}
        }
        public void Stop(string reason){
            string revoke=reason=="local_stop"&&options!=null?options.Owner:null;
            if(reason!="requested")grant=null;
            bool had=options!=null;Request cancelled=starting;
            // Revoke before UI teardown, stdout or cleanup; stale queued frames are invalid.
            active=false;starting=null;options=null;epoch++;deadline=0;output.Session(epoch);
            desktop.ReleaseAll();ui.Cancel();ui.HideSharing();
            if(cancelled!=null)output.Error(cancelled.Id,new Failure("local_consent_denied","Local user cancelled or did not approve sharing"));
            if(revoke!=null){try{store.Forget(revoke);}catch{reason="revoke_failed";}}
            if(had)output.Stopped(reason);
        }
        public void Terminate(string reason){quitting=true;Stop(reason);}
    }
    internal sealed class HeldInput {
        readonly HashSet<string> keys=new HashSet<string>(),buttons=new HashSet<string>();
        readonly Action<InputEvent> send;
        public HeldInput(Action<InputEvent> send){this.send=send;}
        public void Inject(InputEvent e){
            if(e.Type=="key"||e.Type=="button"){
                var set=e.Type=="key"?keys:buttons;string name=e.Type=="key"?e.Code:e.Button;
                if(e.Down==set.Contains(name))return;
                // Reserve a down before SendInput: partial delivery still gets a cleanup up.
                if(e.Down)set.Add(name);send(e);if(!e.Down)set.Remove(name);
            }else send(e);
        }
        public void ReleaseAll(){
            foreach(string k in new List<string>(keys))try{send(new InputEvent{Type="key",Code=k,Down=false});}catch{}
            foreach(string b in new List<string>(buttons))try{send(new InputEvent{Type="button",Button=b,Down=false,X=double.NaN,Y=double.NaN});}catch{}
            keys.Clear();buttons.Clear();
        }
    }
}

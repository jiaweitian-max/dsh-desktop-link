// Copyright (c) 2026 Desktop Link contributors. MIT.
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;
namespace DesktopLink {
    internal sealed class Output : IOutput {
        readonly object gate=new object();readonly Queue<byte[]> replies=new Queue<byte[]>();
        readonly AutoResetEvent wake=new AutoResetEvent(false);readonly Stream stream=Console.OpenStandardOutput();
        readonly Action failed;byte[] frame;int epoch;bool finish,broken;public readonly ManualResetEvent Drained=new ManualResetEvent(false);
        public Output(Action failed){this.failed=failed;var t=new Thread(Write){IsBackground=true,Name="desktop-link.stdout"};t.Start();}
        byte[] Encode(object v){return Encoding.UTF8.GetBytes(Json.Encode(v)+"\n");}
        void Enqueue(object v){var b=Encode(v);bool overflow=false;lock(gate){if(broken)return;if(replies.Count>=128){broken=true;overflow=true;}else replies.Enqueue(b);}if(overflow)failed();wake.Set();}
        public void Reply(string id,object v){Enqueue(new{id=id,ok=true,value=v});}
        public void Error(string id,Failure e){Enqueue(new{id=id,ok=false,error=new{code=e.Code,message=e.Message}});}
        public void Stopped(string reason){Enqueue(new{ @event="stopped",data=new{reason=reason}});}
        public void Session(int value){lock(gate){epoch=value;frame=null;}}
        public void Frame(int value,long sequence,int width,int height,byte[] jpeg){
            if(jpeg.Length>2*1024*1024)return;
            byte[] b=Encode(new{ @event="frame",data=new{sequence=sequence,width=width,height=height,mime="image/jpeg",base64=Convert.ToBase64String(jpeg)}});
            lock(gate){if(broken||finish||value!=epoch)return;frame=b;}wake.Set();
        }
        public void Finish(){lock(gate){finish=true;frame=null;}wake.Set();}
        void Write(){try{while(true){byte[] b=null;lock(gate){if(broken)return;if(replies.Count>0)b=replies.Dequeue();else if(frame!=null){b=frame;frame=null;}else if(finish){Drained.Set();return;}}
                    if(b==null){wake.WaitOne();continue;} // Never interleave a partial NDJSON line.
                    stream.Write(b,0,b.Length);stream.Flush();}}
            catch{lock(gate){broken=true;frame=null;replies.Clear();}failed();}
        }
    }
}

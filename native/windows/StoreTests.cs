// Compiled separately without the desktop, user interface or capture/input code.
using System;
using System.Text;
namespace DesktopLink {
    internal static class StoreTests {
        public static void Main(string[] args){
            var store=new WindowsGrantStore();
            string owner="test-"+Guid.ParseExact(args[1],"D").ToString("D");
            const string payload="Desktop Link storage round trip. No access granted.";
            if(args[0]=="write"){
                if(store.Read(owner)!=null)throw new Exception("Expected a new test slot");
                store.Save(owner,Encoding.UTF8.GetBytes(payload));
            } else {
                try{
                    if(Encoding.UTF8.GetString(store.Read(owner))!=payload)throw new Exception("Cannot restore storage fixture");
                } finally {store.Forget(owner);}
                if(store.Read(owner)!=null)throw new Exception("Fixture revocation failed");
                Console.WriteLine("Windows DPAPI cross-process store/read/delete passed with a random non-grant fixture.");
            }
        }
    }
}

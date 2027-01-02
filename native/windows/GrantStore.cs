using System;
using System.Text;
using System.Security.Cryptography;
using Microsoft.Win32;

namespace DesktopLink {
    // The lookup key is the local Desktop Link public-key fingerprint. DPAPI
    // scopes the envelope to the current Windows account and this identity.
    internal sealed class WindowsGrantStore : IGrantStore {
        const string Path = @"Software\DSH Desktop Link\ApprovedDevices";
        static byte[] Purpose(string owner){return Encoding.UTF8.GetBytes("DesktopLink/v1/"+owner);}
        public byte[] Read(string owner){
            using(var key=Registry.CurrentUser.OpenSubKey(Path)){
                if(key==null)return null;
                var value=key.GetValue(owner) as byte[];
                if(value==null)return null;
                return ProtectedData.Unprotect(value,Purpose(owner),DataProtectionScope.CurrentUser);
            }
        }
        public void Save(string owner,byte[] record){
            byte[] sealedValue=ProtectedData.Protect(record,Purpose(owner),DataProtectionScope.CurrentUser);
            using(var key=Registry.CurrentUser.CreateSubKey(Path)){
                key.SetValue(owner,sealedValue,RegistryValueKind.Binary);
                key.Flush();
            }
        }
        public void Forget(string owner){
            using(var key=Registry.CurrentUser.OpenSubKey(Path,true)){
                if(key!=null){key.DeleteValue(owner,false);key.Flush();}
            }
        }
    }
}

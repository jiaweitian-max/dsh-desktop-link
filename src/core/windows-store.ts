import { execFile } from 'node:child_process'
import { join } from 'node:path'
// Only Desktop Link's newly created/checked private directory is secured. Never
// changes Remote files, profile ACLs, execution policy or system settings.
const pending = new Map<string, Promise<void>>()
const secured=new Map<string,string>()
import {lstat} from 'node:fs/promises'
export async function secureWindowsDirectory(directory: string): Promise<void> {
  if (process.platform !== 'win32') return
  const stat=await lstat(directory),identity=`${stat.dev}:${stat.ino}:${stat.birthtimeMs}`
  if(!stat.isDirectory()||stat.isSymbolicLink())throw new Error('Invalid private directory')
  if(secured.get(directory)===identity)return
  const prior = pending.get(directory)
  if (prior) return prior
  const script = `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; $stage=0; try { $p=$env:DESKTOP_LINK_STORE; $stage=1; $item=Get-Item -LiteralPath $p -Force; if((-not $item.PSIsContainer) -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Invalid private directory'}; $stage=2; $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User; $stage=3; $acl=New-Object Security.AccessControl.DirectorySecurity; $acl.SetAccessRuleProtection($true,$false); $rule=New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'); $acl.AddAccessRule($rule); $stage=4; [IO.Directory]::SetAccessControl($p,$acl); $stage=5; $check=[IO.Directory]::GetAccessControl($p,[Security.AccessControl.AccessControlSections]::Access); if(-not $check.AreAccessRulesProtected){throw 'Private directory ACL not protected'}; $rules=$check.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]); if($rules.Count -ne 1){throw 'Expected one private access rule'}; foreach($r in $rules){if($r.IdentityReference.Value -ne $sid.Value -or $r.AccessControlType -ne 'Allow' -or $r.FileSystemRights -ne 'FullControl' -or $r.InheritanceFlags -ne 'ContainerInherit,ObjectInherit'){throw 'Unexpected private directory ACL'}} } catch { [Console]::Error.Write('DL_ACL_STAGE='+$stage+'; DL_ACL_HRESULT='+$_.Exception.HResult+'; DL_ACL_KIND='+$_.Exception.GetType().Name+'; DL_ACL_FQID='+$_.FullyQualifiedErrorId); exit 1 }`
  const task = new Promise<void>((resolve, reject) => {
    execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 10000, maxBuffer: 4096, env: { ...process.env, DESKTOP_LINK_STORE: directory } },
      (error,_stdout,stderr) => {
        if(!error){resolve();return}
        const code=typeof error.code==='number'?error.code:typeof error.code==='string'?error.code:'unknown'
        // Only classified error labels reach the UI; never raw path/user output.
        const category=/SeSecurityPrivilege/.test(stderr)?'dacl-privilege':/DESKTOP_LINK_STORE|LiteralPath|Path.*null/.test(stderr)?'store-path':/LanguageMode|ConstrainedLanguage|only core types|受限语言/.test(stderr)?'constrained-language':/not recognized|无法将/.test(stderr)?'command-unavailable':'subprocess'
        reject(new Error(`Cannot establish current-user-only Desktop Link private-store ACL (${category}; stage=${/DL_ACL_STAGE=([0-5])/.exec(stderr)?.[1]??'unknown'}; kind=${/DL_ACL_KIND=([A-Za-z]+)/.exec(stderr)?.[1]??'unknown'}; hresult=${/DL_ACL_HRESULT=(-?[0-9]+)/.exec(stderr)?.[1]??'unknown'}; reason=${/DL_ACL_FQID=([A-Za-z]+)/.exec(stderr)?.[1]??'unknown'}; exit=${code}; signal=${error.signal??'none'})`))
      })
  })
  pending.set(directory, task)
  try { await task;secured.set(directory,identity) } finally { if (pending.get(directory) === task) pending.delete(directory) }
}

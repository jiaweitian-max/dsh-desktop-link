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
  const script = `$ErrorActionPreference='Stop'; $p=$env:DESKTOP_LINK_STORE; $item=Get-Item -LiteralPath $p -Force; if((-not $item.PSIsContainer) -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Invalid private directory'}; $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User; $acl=[IO.Directory]::GetAccessControl($p,[Security.AccessControl.AccessControlSections]::Access); $acl.SetAccessRuleProtection($true,$false); foreach($r in @($acl.Access)){[void]$acl.RemoveAccessRuleSpecific($r)}; $rule=New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'); $acl.AddAccessRule($rule); [IO.Directory]::SetAccessControl($p,$acl); $check=Get-Acl -LiteralPath $p; if(-not $check.AreAccessRulesProtected){throw 'Private directory ACL not protected'}; foreach($r in $check.Access){if($r.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -ne $sid.Value){throw 'Unexpected private directory ACL'}}`
  const task = new Promise<void>((resolve, reject) => {
    execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 10000, maxBuffer: 4096, env: { ...process.env, DESKTOP_LINK_STORE: directory } },
      error => error ? reject(new Error('Cannot establish current-user-only Desktop Link private-store ACL')) : resolve())
  })
  pending.set(directory, task)
  try { await task;secured.set(directory,identity) } finally { if (pending.get(directory) === task) pending.delete(directory) }
}

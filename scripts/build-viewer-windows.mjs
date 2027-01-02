import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, stat, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { basename, delimiter, dirname, join, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "native/viewer-windows");
const bin = join(root, "native/bin/win32-x64");
const scratchBase = join(root, "native/.build");
const test = process.argv.slice(2).includes("--test-protocol");
const win = process.platform === "win32";
const dotnetName = win ? "dotnet.exe" : "dotnet";
const newline = String.fromCharCode(10);
const runtimeConfig = (name) => JSON.stringify({ runtimeOptions: { tfm: "net8.0", framework: { name, version: "8.0.0" } } }) + newline;

async function exists(path) { try { return (await stat(path)).isFile(); } catch { return false; } }
async function latest(path, filter) {
  try {
    const dirs = await readdir(path, { withFileTypes: true });
    const entries = dirs.filter((d) => d.isDirectory() && filter.test(d.name)).map((d) => d.name);
    entries.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    return entries.length ? join(path, entries.at(-1)) : undefined;
  } catch { return undefined; }
}

async function toolchain() {
  const environment = [process.env.DOTNET_ROOT, ...(process.env.PATH ?? "").split(delimiter), ...(win ? ["C:/Program Files/dotnet"] : [])].filter(Boolean);
  const explicitNames = ["DSH_VIEWER_CSC_DLL", "DSH_VIEWER_CORE_REF", "DSH_VIEWER_DESKTOP_REF"];
  const explicit = explicitNames.map((n) => process.env[n]);
  if (explicit.some(Boolean)) {
    if (!explicit.every(Boolean) || !process.env.DOTNET_ROOT) throw Error("Set DOTNET_ROOT and all three DSH_VIEWER_* reference/compiler paths for a standalone Roslyn installation.");
    const host = join(process.env.DOTNET_ROOT, dotnetName);
    if (!await exists(host) || !await exists(explicit[0])) throw Error("Viewer compiler or .NET host is missing.");
    return { host, compiler: host, args: [explicit[0]], core: explicit[1], desktop: explicit[2], roslyn: true };
  }
  for (const dir of environment) {
    const host = join(dir, dotnetName);
    if (!await exists(host)) continue;
    const sdk = await latest(join(dir, "sdk"), /^8\.0\.\d+$/);
    const coreRef = await latest(join(dir, "packs/Microsoft.NETCore.App.Ref"), /^8\.0\.\d+$/);
    const deskRef = await latest(join(dir, "packs/Microsoft.WindowsDesktop.App.Ref"), /^8\.0\.\d+$/);
    if (sdk && coreRef && deskRef) {
      const roslyn = join(sdk, "Roslyn/bincore/csc.dll");
      if (await exists(roslyn)) return { host, compiler: host, args: [roslyn], core: join(coreRef, "ref/net8.0"), desktop: join(deskRef, "ref/net8.0"), roslyn: true };
    }
    if (!win) continue;
    const compiler = join(process.env.WINDIR ?? "C:/Windows", "Microsoft.NET/Framework64/v4.0.30319/csc.exe");
    const core = await latest(join(dir, "shared/Microsoft.NETCore.App"), /^8\.0\.\d+$/);
    const desktop = await latest(join(dir, "shared/Microsoft.WindowsDesktop.App"), /^8\.0\.\d+$/);
    if (core && desktop && await exists(compiler)) return { host, compiler, args: [], core, desktop, roslyn: false };
  }
  throw Error("Viewer build needs an existing .NET 8 SDK with Windows Desktop reference pack, or Windows x64 with the existing Framework compiler and .NET 8 Desktop runtime. No tooling is installed automatically.");
}

const tc = await toolchain();
await mkdir(scratchBase, { recursive: true });
const scratch = await mkdtemp(join(scratchBase, "build-viewer-windows-"));
const frameworkAllow = /^(?:mscorlib|netstandard|System(?:\.[A-Za-z][A-Za-z0-9.]*)?)\.dll$/;
async function compile(name, files, desktop) {
  const refs = new Map();
  for (const dir of [tc.core, ...(desktop ? [tc.desktop] : [])]) {
    for (const name of (await readdir(dir)).sort()) {
      if (frameworkAllow.test(name) && !name.endsWith(".Native.dll")) refs.set(name.toLowerCase(), join(dir, name));
    }
  }
  if (!refs.has("system.runtime.dll") || (desktop && !refs.has("system.windows.forms.dll"))) throw Error("The Windows/Desktop reference paths do not contain the required assemblies.");
  const dll = join(scratch, name + ".dll");
  const opts = ["/nologo", "/nostdlib+", "/utf8output", "/codepage:65001", "/optimize+", "/langversion:5", "/warnaserror+", desktop ? "/target:winexe" : "/target:exe", desktop ? "/platform:x64" : "/platform:anycpu", ...(tc.roslyn ? ["/deterministic+"] : []), "/out:" + dll];
  opts.push(...Array.from(refs.values(), (p) => "/reference:" + p), ...files.map((f) => join(source, f)));
  if (opts.some((arg) => arg.includes('"') || arg.includes(String.fromCharCode(10)) || arg.includes(String.fromCharCode(13)))) throw Error("Unsupported compiler path characters.");
  const response = join(scratch, name + ".rsp");
  await writeFile(response, opts.map((arg) => '"' + arg + '"').join(newline) + newline);
  const result = spawnSync(tc.compiler, [...tc.args, "/noconfig", "@" + response], { stdio: "inherit", timeout: 30000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error("Viewer C# compile failed: " + result.status);
  const config = join(scratch, name + ".runtimeconfig.json");
  await writeFile(config, runtimeConfig(desktop ? "Microsoft.WindowsDesktop.App" : "Microsoft.NETCore.App"));
  return [dll, config];
}

const files = await compile("desktop-link-viewer", ["ViewerProtocol.cs", "ViewerWindow.cs", "ViewerMain.cs"], true);
if (test) {
  const [testDll] = await compile("viewer-protocol-tests", ["ViewerProtocol.cs", "ViewerProtocolTests.cs"], false);
  const result = spawnSync(tc.host, [testDll], { stdio: "inherit", timeout: 10000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error("Windows viewer protocol test failed: " + result.status);
}
await mkdir(bin, { recursive: true });
for (const file of files) await copyFile(file, join(bin, basename(file)));
console.log("Built the Windows x64 Desktop Link viewer; no remote device, GUI, capture or input used.");

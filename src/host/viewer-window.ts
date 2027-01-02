import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { inputEventSchema, MAX_FRAME_BYTES, type InputEvent } from '../core/protocol.js'
import { nativePackageRoot, windowsRuntime } from './native-platform.js'

export type ViewerLocale = 'zh' | 'en'
export interface ViewerFrame { bytes: Buffer; sequence: number; width: number; height: number }
export interface ViewerWindow { frame(value: ViewerFrame): void; close(): void }
export interface ViewerEvents { focus(value: boolean): void; input(value: InputEvent): void; closed(failed: boolean): void }
export type ViewerFactory = (mode: 'view' | 'control', locale: ViewerLocale, events: ViewerEvents, signal: AbortSignal) => Promise<ViewerWindow>
const response = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }).strict(),
  z.object({ type: z.literal('frameAck'), sequence: z.number().int().nonnegative() }).strict(),
  z.object({ type: z.literal('focus'), focused: z.boolean() }).strict(),
  z.object({ type: z.literal('input'), event: inputEventSchema }).strict(),
  z.object({ type: z.literal('close') }).strict(),
])

// Pipes only, one frame outstanding and at most one replacement buffered. No disk or network relay.
export function connectViewerPipe(child: ChildProcessWithoutNullStreams, events: ViewerEvents, signal: AbortSignal): Promise<ViewerWindow> {
  return new Promise((resolve, reject) => {
    let ready = false, closed = false, focus = false, receivedFrame = false, text = ''
    let pending: ViewerFrame | undefined, outstanding: number | undefined, ackTimeout: NodeJS.Timeout | undefined
    let latestSequence = -1
    const readyTimeout = setTimeout(() => end(true), 4000)
    function end(failed: boolean, notify = true) {
      if (closed) return
      closed = true; pending = undefined; clearTimeout(readyTimeout); clearTimeout(ackTimeout)
      signal.removeEventListener('abort', abort)
      child.stdin.end('{"type":"close"}\n')
      const kill = setTimeout(() => child.kill('SIGKILL'), 750); kill.unref()
      child.once('close', () => clearTimeout(kill))
      if (!ready) reject(new Error('Desktop Link viewer closed before it was ready'))
      else if (notify) events.closed(failed)
    }
    function abort() { end(false, false) }
    function flush() {
      if (!ready || closed || !pending || outstanding !== undefined) return
      const { bytes, sequence, width, height } = pending; pending = undefined; outstanding = sequence
      child.stdin.write(JSON.stringify({ type: 'frame', sequence, width, height, base64: bytes.toString('base64') }) + '\n')
      ackTimeout = setTimeout(() => end(true), 4000)
    }
    child.stdin.on('error', () => end(true))
    child.stdout.on('error', () => end(true))
    child.on('error', () => end(true))
    child.on('close', () => end(true))
    child.stderr.resume()
    child.stdout.setEncoding('utf8').on('data', data => {
      if (closed) return
      text += data
      for (let at; (at = text.indexOf('\n')) !== -1;) {
        const line = text.slice(0, at); text = text.slice(at + 1)
        if (line.length > 1024) { end(true); return }
        try {
          const msg = response.parse(JSON.parse(line))
          if (msg.type === 'close') { end(false); return }
          if (msg.type === 'ready' && !ready) {
            ready = true; clearTimeout(readyTimeout)
            resolve({ frame(value) {
              if (closed || value.bytes.length < 4 || value.bytes.length > MAX_FRAME_BYTES) return
              if (!Number.isSafeInteger(value.sequence) || value.sequence <= latestSequence) return
              latestSequence = value.sequence
              pending = value; flush()
            }, close: () => end(false, false) })
          } else if (ready && msg.type === 'frameAck' && msg.sequence === outstanding) {
            outstanding = undefined; receivedFrame = true; clearTimeout(ackTimeout); flush()
          } else if (ready && msg.type === 'focus') {
            focus = msg.focused; events.focus(focus)
          } else if (ready && msg.type === 'input' && msg.event.type !== 'heartbeat') {
            if (focus && receivedFrame) events.input(msg.event)
          } else { end(true); return }
        } catch { end(true); return }
        if (closed) return
      }
      if (text.length > 1024) end(true)
    })
    if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true })
  })
}

export async function openNativeViewer(mode: 'view' | 'control', locale: ViewerLocale, events: ViewerEvents, signal: AbortSignal): Promise<ViewerWindow> {
  const root = nativePackageRoot(import.meta.url)
  const win = process.platform === 'win32' && process.arch === 'x64'
  const binary = win ? resolve(root, 'native/bin/win32-x64/desktop-link-viewer.dll') : resolve(root, 'native/bin/desktop-link-viewer')
  if (!win && process.platform !== 'darwin') throw new Error('Unsupported native viewer platform')
  await access(binary)
  const command = win ? await windowsRuntime() : binary
  signal.throwIfAborted()
  if (!command) throw new Error('Windows Desktop runtime is unavailable')
  const child = spawn(command, [...(win ? [binary] : []), '--viewer', mode, locale], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  return connectViewerPipe(child, events, signal)
}

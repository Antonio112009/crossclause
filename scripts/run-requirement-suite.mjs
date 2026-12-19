// SPDX-License-Identifier: AGPL-3.0-only
import { spawn } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'

const maxOutputBytes = 1024 * 1024
const groupSupported = process.platform !== 'win32'

function signalGroup(pid, signal) {
  try {
    return process.kill(-pid, signal)
  } catch (error) {
    if (error.code !== 'ESRCH') throw error
    return false
  }
}

async function stopSuite(child, cleanupTime) {
  if (!child.pid) return
  if (!groupSupported) {
    child.kill('SIGKILL')
    return
  }

  if (!signalGroup(child.pid, 'SIGTERM')) return
  const deadline = performance.now() + cleanupTime
  while (performance.now() < deadline) {
    await wait(50)
    if (!signalGroup(child.pid, 0)) return
  }
  signalGroup(child.pid, 'SIGKILL')
}

export function runRequirementSuite(args, {cwd, env, timeout, signal, executable = process.execPath, cleanupTime = 5000}) {
  if (signal?.aborted) return Promise.resolve({stdout: '', stderr: '', reason: 'EINTR'})
  return new Promise(resolve => {
    const child = spawn(executable, args, {
      cwd, env, detached: groupSupported, stdio: ['ignore', 'pipe', 'pipe'],
    })
    let reason
    let stopping
    let cleanupError

    function stop(failure) {
      if (stopping) return
      reason ??= failure
      stopping = stopSuite(child, cleanupTime).catch(error => {
        cleanupError = error.code ?? 'unknown error'
      })
    }

    function capture(stream) {
      const chunks = []
      let size = 0
      stream.on('data', chunk => {
        const remaining = maxOutputBytes - size
        if (remaining > 0) chunks.push(chunk.subarray(0, remaining))
        size += Math.min(chunk.length, remaining)
        if (chunk.length > remaining) stop('ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
      })
      return () => Buffer.concat(chunks).toString('utf8')
    }

    const stdout = capture(child.stdout)
    const stderr = capture(child.stderr)
    const interrupt = () => stop('EINTR')
    signal?.addEventListener('abort', interrupt, {once: true})
    const timer = setTimeout(() => stop('ETIMEDOUT'), timeout)
    child.once('error', error => { reason ??= error.code ?? 'suite or reporter error' })
    child.once('close', async code => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', interrupt)
      await stopping
      resolve({
        stdout: stdout(),
        stderr: stderr() + (cleanupError ? '\nSuite cleanup failed: ' + cleanupError + '\n' : ''),
        reason: reason ?? (code === 0 ? undefined : 'suite or reporter error'),
      })
    })
  })
}

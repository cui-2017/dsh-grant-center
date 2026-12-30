import { Worker } from 'node:worker_threads'
import { OperationError } from './op-path.mjs'

const unavailable = '本机程序目录或登记内容无法核验。'
const cancelled = '程序核验已取消。'
const timedOut = '程序核验超时，本次未启动。'
const busy = '有程序核验正在进行，本次未排队。'
const deadlineMs = 3000
let occupied = false

export async function verifyInWorker(input, signal) {
  if (signal?.aborted) throw new OperationError(cancelled)
  if (occupied) throw new OperationError(busy)
  occupied = true
  const deadline = performance.now() + deadlineMs
  let worker
  try {
    worker = new Worker(new URL('./op-verify-entry.mjs', import.meta.url), {
      workerData: input, execArgv: [], env: {}, stdout: true, stderr: true,
    })
  } catch {
    occupied = false
    throw new OperationError(unavailable)
  }
  worker.stdout.resume()
  worker.stderr.resume()
  return new Promise((resolve, reject) => {
    let response
    let settled = false
    const timer = setTimeout(() => stop(timedOut), Math.max(0, deadline - performance.now()))
    const cancel = () => stop(cancelled)

    function complete(staging, detail) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      if (staging) resolve(staging)
      else reject(new OperationError(detail))
    }

    function stop(detail) {
      complete(null, detail)
      worker.terminate().catch(() => {})
    }

    worker.once('message', (value) => { response = value })
    worker.on('error', () => stop(unavailable))
    worker.once('exit', (code) => {
      // Keep the slot occupied until exit, including when the worker is still in a filesystem call.
      occupied = false
      if (performance.now() >= deadline) complete(null, timedOut)
      else complete(code === 0 ? response?.staging : null, unavailable)
    })
    signal?.addEventListener('abort', cancel, { once: true })
    if (signal?.aborted) cancel()
  })
}

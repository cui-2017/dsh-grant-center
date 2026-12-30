import { parentPort, workerData } from 'node:worker_threads'
import { prepareProgram } from './op-program.mjs'

try {
  parentPort.postMessage({ staging: prepareProgram(workerData) })
} catch {
  parentPort.postMessage(null)
} finally {
  parentPort.close()
}

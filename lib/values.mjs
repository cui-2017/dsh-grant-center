import { randomUUID, createHash } from 'node:crypto'

export const fresh = () => randomUUID()
export const digest = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')
export class Notice extends Error {
  constructor(message, uncertain = false) {
    super(message)
    this.uncertain = uncertain
  }
}
export function check(condition, message) {
  if (!condition) throw new Notice(message)
}
export function text(value, max = 200) {
  check(typeof value === 'string' && value.length > 0 && value.length <= max && value === value.trim()
    && !/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u.test(value), '字段为空、过长或含不可见字符。')
  return value
}
export function keys(value, allowed) {
  check(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(k => allowed.includes(k)), '请求字段无法核实。')
}
export function count(n, max) {
  check(Number.isSafeInteger(n) && n >= 1 && n <= max, '请核对次数与有效期，不能扩大原预览。')
  return n
}
export const publicError = (e) => e instanceof Notice ? e.message : '无法核实操作结果，请查看记录，不要重发。'

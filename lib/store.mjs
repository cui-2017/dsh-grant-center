// No grant, token, body, program output, raw path or message text is written here.
import { DatabaseSync } from 'node:sqlite'
import { lstatSync, mkdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { check, digest } from './values.mjs'

const scopes = new Set(['session','task'])

function hasScope(db) {
  return db.prepare('PRAGMA table_info(gc_run)').all().some(column => column.name === 'scope')
}

function openDatabase(file, readOnly = false) {
  if (file !== ':memory:') {
    const dir = path.dirname(file)
    check(path.isAbsolute(file), '本地回执目录必须是绝对路径。')
    // Only a single dedicated child of an existing, non-synced local directory.
    const physical = p => path.normalize(realpathSync.native(p)) === path.normalize(p)
    check(physical(path.dirname(dir)), '回执目录的父目录已变化。')
    if (!readOnly) {
      try { mkdirSync(dir, { mode: 0o700 }) } catch (e) { if (e.code !== 'EEXIST') throw e }
    }
    check(lstatSync(dir).isDirectory() && physical(dir), '回执目录身份不符。')
    for (const suffix of ['', '-journal', '-wal', '-shm']) {
      const st = lstatSync(file + suffix, { throwIfNoEntry: false })
      check(!st || (st.isFile() && !st.isSymbolicLink() && st.nlink === 1 && physical(file + suffix)), '回执文件类型不受支持。')
    }
  }
  const db = new DatabaseSync(file, { timeout: 80, allowExtension: false, readOnly })
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY;')
    if (readOnly) return db
    db.exec(`PRAGMA synchronous=FULL; BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS gc_run(
        op TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL, subject TEXT NOT NULL,
        resource TEXT NOT NULL, owner TEXT NOT NULL, stamp INTEGER NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('claimed','started','ok','failed','unknown','partial','cancelled')),
        scope TEXT CHECK(scope IN ('session','task'))
      ) STRICT;
      CREATE UNIQUE INDEX IF NOT EXISTS gc_one_writer ON gc_run(resource)
        WHERE status IN ('claimed','started','unknown','partial');`)
    // Older operation keys and owners are hashed. Keep their reservations without guessing their scope.
    if (!hasScope(db)) db.exec("ALTER TABLE gc_run ADD COLUMN scope TEXT CHECK(scope IN ('session','task'))")
    db.exec('COMMIT;')
    return db
  } catch (e) { db.close(); throw e }
}

function readRecent(db, scope, owner) {
  const scoped = hasScope(db)
  const hasLegacy = !!db.prepare(scoped
    ? 'SELECT 1 FROM gc_run WHERE scope IS NULL LIMIT 1'
    : 'SELECT 1 FROM gc_run LIMIT 1').get()
  if (!scoped) return { rows: [], hasLegacy }
  const rows = owner === undefined
    ? db.prepare('SELECT id,stamp AS time,status FROM gc_run WHERE scope=? ORDER BY stamp DESC LIMIT 20').all(scope)
    : db.prepare('SELECT id,stamp AS time,status FROM gc_run WHERE scope=? AND owner=? ORDER BY stamp DESC LIMIT 20').all(scope,digest(owner))
  return { rows, hasLegacy }
}

// Durable insert-before-start. A crash leaves the slot closed for reconciliation.
export function makeStore(file) {
  let db, closed = false
  const connect = () => {
    check(!closed, '授权中心已停用。')
    return db ??= openDatabase(file)
  }
  const transition = (id, from, to) => {
    const result = connect().prepare('UPDATE gc_run SET status=? WHERE id=? AND status=?').run(to, id, from)
    check(result.changes === 1, '原编号状态已变化，停止操作并核对回执。')
  }
  return {
    ready() { connect() },
    claim({ op, id, scope, subject, resource, owner, time }) {
      check(scopes.has(scope), '回执作用域无法核实。')
      const result = connect().prepare(`INSERT INTO gc_run(op,id,subject,resource,owner,stamp,status,scope)
        VALUES(?,?,?,?,?,?,'claimed',?) ON CONFLICT DO NOTHING`).run(digest(op), id, digest(subject), digest(resource), digest(owner), time, scope)
      return result.changes === 1
    },
    started(id) { transition(id, 'claimed', 'started') },
    cancelled(id) { transition(id, 'claimed', 'cancelled') },
    finish(id, status) {
      check(['ok','failed','unknown','partial'].includes(status), '结果未知。')
      transition(id, 'started', status)
    },
    recent({scope,owner}) {
      check(!closed && scopes.has(scope), '回执作用域无法核实。')
      if (db) return readRecent(db,scope,owner)
      if (file === ':memory:' || !lstatSync(file, {throwIfNoEntry:false})) return {rows:[],hasLegacy:false}
      const reader = openDatabase(file,true)
      try { return readRecent(reader,scope,owner) } finally { reader.close() }
    },
    close() { closed = true; db?.close(); db = undefined }
  }
}

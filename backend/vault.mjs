import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { chmodSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { validateState } from '../src/domain.ts'

export class ApiError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
  }
}

export const MAX_STATE = 64 * 1024 * 1024
const FORMAT = 'SoloFlow/backup/1'
const aad = (revision) => Buffer.from('SoloFlow/vault/1/' + revision)

// KDF settings belong to format 1. Never take resource limits from a file.
function derive(password, salt) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 1024) {
    throw new ApiError(400, 'invalid_password')
  }
  return scryptSync(password, salt, 32, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 })
}

function seal(bytes, key, context) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(context)
  const data = cipher.update(bytes)
  cipher.final()
  return Buffer.concat([iv, cipher.getAuthTag(), data])
}

function open(bytes, key, context, error) {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12), { authTagLength: 16 })
    decipher.setAAD(context)
    decipher.setAuthTag(bytes.subarray(12, 28))
    const plain = decipher.update(bytes.subarray(28))
    decipher.final() // authenticate before returning any plaintext
    return plain
  } catch {
    throw new ApiError(400, error)
  }
}

function fromBase64(value, max) {
  if (typeof value !== 'string' || value.length > Math.ceil(max / 3) * 4)
    throw new ApiError(400, 'invalid_backup')
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length > max || bytes.toString('base64') !== value) throw new ApiError(400, 'invalid_backup')
  return bytes
}

export function createVault(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const file = join(directory, 'soloflow.sqlite')
  const db = new DatabaseSync(file)
  chmodSync(file, 0o600)
  db.exec(`
    PRAGMA secure_delete = ON;
    PRAGMA journal_mode = DELETE;
    PRAGMA synchronous = FULL;
    PRAGMA temp_store = MEMORY;
    CREATE TABLE IF NOT EXISTS workspace(
      id INTEGER PRIMARY KEY CHECK (id=1),
      revision INTEGER NOT NULL,
      salt BLOB,
      payload BLOB
    ) STRICT;
    INSERT OR IGNORE INTO workspace VALUES (1, 0, NULL, NULL);
  `)
  const read = db.prepare('SELECT revision, salt, payload FROM workspace WHERE id=1')
  const write = db.prepare(
    'UPDATE workspace SET revision=revision+1, salt=?, payload=? WHERE id=1 AND revision=?',
  )
  let key
  let activeSalt

  function lock() {
    key?.fill(0)
    key = activeSalt = undefined
  }

  function current() {
    const row = read.get()
    if (activeSalt && (!row.salt || !activeSalt.equals(row.salt))) lock()
    return row
  }

  function assertUnlocked(row = current()) {
    if (row.salt && !key) throw new ApiError(423, 'locked')
  }

  function plaintext(row) {
    assertUnlocked(row)
    return row.salt ? open(row.payload, key, aad(row.revision), 'invalid_password') : row.payload
  }

  function state() {
    const row = current()
    const encrypted = !!row.salt
    const locked = encrypted && !key
    const data = !row.payload || locked ? null : JSON.parse(Buffer.from(plaintext(row)).toString())
    return { revision: row.revision, encrypted, locked, data }
  }

  function store(revision, bytes, salt, secret) {
    const payload = salt ? seal(bytes, secret, aad(revision + 1)) : bytes
    if (!write.run(salt, payload, revision).changes) throw new ApiError(409, 'conflict')
  }

  return {
    state,
    assertUnlocked,
    lock,
    close() {
      lock()
      db.close()
    },
    save({ revision, data }) {
      const row = current()
      assertUnlocked(row)
      if (revision !== row.revision) throw new ApiError(409, 'conflict')
      if (!validateState(data)) throw new ApiError(400, 'invalid_data')
      const bytes = Buffer.from(JSON.stringify(data))
      if (bytes.length > MAX_STATE) throw new ApiError(413, 'too_large')
      store(revision, bytes, row.salt, key)
      return { revision: revision + 1, encrypted: !!row.salt, locked: false, data }
    },
    encrypt({ revision, password }) {
      const row = current()
      assertUnlocked(row)
      if (revision !== row.revision || row.salt || !row.payload) throw new ApiError(409, 'conflict')
      const salt = randomBytes(16)
      const secret = derive(password, salt)
      try {
        store(revision, row.payload, salt, secret)
      } catch (err) {
        secret.fill(0)
        throw err
      }
      activeSalt = salt
      key = secret
      return state()
    },
    unlock({ password }) {
      const row = current()
      if (!row.salt) throw new ApiError(409, 'conflict')
      const secret = derive(password, row.salt)
      try {
        open(row.payload, secret, aad(row.revision), 'invalid_password')
      } catch (err) {
        secret.fill(0)
        throw err
      }
      lock()
      activeSalt = Buffer.from(row.salt)
      key = secret
      return state()
    },
    backup({ password }) {
      const bytes = plaintext(current())
      if (!bytes) throw new ApiError(400, 'invalid_data')
      const salt = randomBytes(16)
      const temp = derive(password, salt)
      try {
        const payload = seal(bytes, temp, Buffer.from(FORMAT))
        return { format: FORMAT, salt: salt.toString('base64'), payload: payload.toString('base64') }
      } finally {
        temp.fill(0)
      }
    },
    // Opening a backup is read-only. The UI validates, confirms and saves via
    // the same optimistic revision check used for any other workspace edit.
    restore({ backup, password }) {
      assertUnlocked()
      if (backup?.format !== FORMAT) throw new ApiError(400, 'invalid_backup')
      const salt = fromBase64(backup.salt, 16)
      const payload = fromBase64(backup.payload, MAX_STATE + 28)
      if (salt.length !== 16 || payload.length < 30) throw new ApiError(400, 'invalid_backup')
      const temp = derive(password, salt)
      try {
        const bytes = open(payload, temp, Buffer.from(FORMAT), 'invalid_backup')
        const data = JSON.parse(bytes.toString())
        if (!validateState(data)) throw new ApiError(400, 'invalid_backup')
        return { data }
      } catch {
        throw new ApiError(400, 'invalid_backup')
      } finally {
        temp.fill(0)
      }
    },
  }
}

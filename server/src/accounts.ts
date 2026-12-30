import { argon2, randomBytes, timingSafeEqual, createHmac } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import type { Course, Period } from '@night-slide/shared'

interface Account {
  id: number
  nick: string
  salt: string
  digest: string
  recovery: string
}
export function periodStart(period: Period, now: number) {
  if (period === 'all') return 0
  const d = new Date(now)
  d.setUTCHours(0,0,0,0)
  d.setUTCDate(period === 'monthly' ? 1 : d.getUTCDate() - (d.getUTCDay() + 6) % 7)
  return d.getTime()
}

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    argon2('argon2id', {
      message: password, nonce: Buffer.from(salt,'hex'), memory: 65536, passes: 3, parallelism: 1, tagLength: 32,
    }, (err, hash) => err ? reject(err) : resolve(hash))
  })
}
const hex = (length: number) => randomBytes(length).toString('hex')

export class Accounts {
  private readonly db: DatabaseSync
  private readonly key: string

  constructor(path: string, key: string) {
    if (key.length < 32) throw Error('Set a random RECOVERY_KEY of at least 32 characters in .env')
    this.key = key
    this.db = new DatabaseSync(path, { enableForeignKeyConstraints: true })
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS accounts(
        id INTEGER PRIMARY KEY AUTOINCREMENT, nick TEXT COLLATE NOCASE UNIQUE NOT NULL,
        salt TEXT NOT NULL, digest TEXT NOT NULL, recovery TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS points(
        player INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        track TEXT NOT NULL, day INTEGER NOT NULL, score INTEGER NOT NULL,
        PRIMARY KEY(player,track,day)
      );
    `)
  }

  private tag(code: string) { return createHmac('sha256', this.key).update(code).digest('hex') }
  private read(nick: string) {
    return this.db.prepare('SELECT * FROM accounts WHERE nick=?').get(nick) as unknown as Account | undefined
  }

  async register(nick: string, password: string) {
    const salt = hex(16), recovery = hex(20)
    const hash = await derive(password, salt)
    const row = this.db.prepare('INSERT OR IGNORE INTO accounts(nick,salt,digest,recovery) VALUES(?,?,?,?)')
      .run(nick, salt, hash.toString('hex'), this.tag(recovery))
    if (row.changes) return { id: Number(row.lastInsertRowid), nick, recovery }
  }

  async login(nick: string, password: string) {
    const a = this.read(nick)
    const hash = await derive(password, a?.salt ?? hex(16))
    if (!a || !timingSafeEqual(hash, Buffer.from(a.digest, 'hex'))) return
    const current = this.read(nick)
    if (current?.id === a.id && current.digest === a.digest) return { id: a.id, nick: a.nick }
  }

  async recover(nick: string, password: string, code: string) {
    const a = this.read(nick)
    const salt = hex(16), recovery = hex(20)
    const hash = await derive(password, salt)
    if (!a) return
    const row = this.db.prepare('UPDATE accounts SET salt=?,digest=?,recovery=? WHERE id=? AND recovery=?')
      .run(salt, hash.toString('hex'), this.tag(recovery), a.id, this.tag(code))
    if (row.changes) return { id: a.id, nick: a.nick, recovery }
  }

  async delete(id: number, nick: string, password: string) {
    const a = this.read(nick)
    if (!a || a.id !== id || !timingSafeEqual(await derive(password, a.salt), Buffer.from(a.digest, 'hex'))) return false
    return !!this.db.prepare('DELETE FROM accounts WHERE id=? AND digest=?').run(id, a.digest).changes
  }

  bank(id: number, track: Course, points: number, now = Date.now()) {
    if (!Number.isSafeInteger(points) || points <= 0) return
    this.db.prepare(`INSERT INTO points(player,track,day,score) VALUES(?,?,?,?)
      ON CONFLICT(player,track,day) DO UPDATE SET score=score+excluded.score`)
      .run(id, track, Math.floor(now / 86400000) * 86400000, points)
  }

  rank(period: Period, track: Course | '', now = Date.now()) {
    return this.db.prepare(`SELECT a.nick AS nick,SUM(p.score) AS points FROM points p
      JOIN accounts a ON a.id=p.player WHERE p.day>=? AND (?='' OR p.track=?)
      GROUP BY a.id ORDER BY points DESC,a.nick ASC LIMIT 20`).all(periodStart(period,now),track,track)
      .map(row => ({ nick: String(row.nick), points: Number(row.points) }))
  }

  close() { this.db.close() }
}

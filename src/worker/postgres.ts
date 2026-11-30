import { Pool, type PoolClient, type QueryResult } from 'pg'
import type { Database, DatabaseStatement } from './env'

export function preparePlaceholders(sql: string) {
  let output = ''
  let index = 0
  let quote: "'" | '"' | null = null
  let lineComment = false
  let blockComment = false

  for (let i = 0; i < sql.length; i++) {
    const char = sql[i]
    const next = sql[i + 1]

    if (lineComment) {
      output += char
      if (char === '\n') lineComment = false
      continue
    }
    if (blockComment) {
      output += char
      if (char === '*' && next === '/') {
        output += next
        i++
        blockComment = false
      }
      continue
    }
    if (quote) {
      output += char
      if (char === quote) {
        if (next === quote) {
          output += next
          i++
        } else {
          quote = null
        }
      }
      continue
    }
    if ((char === '-' && next === '-') || (char === '/' && next === '*')) {
      output += char + next
      i++
      lineComment = char === '-'
      blockComment = char === '/'
      continue
    }
    if (char === "'" || char === '"') {
      quote = char
      output += char
      continue
    }
    output += char === '?' ? `$${++index}` : char
  }
  return output
}

export class PostgresStatement implements DatabaseStatement {
  constructor(
    private pool: Pool,
    private sql: string,
    private params: unknown[] = [],
  ) {}

  bind(...params: unknown[]) {
    return new PostgresStatement(this.pool, this.sql, params)
  }

  private prepareSql() {
    return preparePlaceholders(this.sql)
  }

  async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
    const result = await this.execute()
    if (column) return (result.results[0]?.[column] as T) ?? null
    return (result.results[0] as T) ?? null
  }

  async all<T = Record<string, unknown>>() {
    const result = await this.execute()
    return { ...result, results: result.results as T[] }
  }

  async run() {
    const result = await this.execute()
    return { success: true, meta: { changes: result.rowCount ?? 0 } }
  }

  async executeWith(client: Pool | PoolClient) {
    const result: QueryResult = await client.query(this.prepareSql(), this.params)
    return {
      results: result.rows,
      rowCount: result.rowCount,
    }
  }

  private async execute() {
    const result = await this.executeWith(this.pool)
    return {
      results: result.results,
      rowCount: result.rowCount,
    }
  }
}

export class PostgresDatabase implements Database {
  constructor(public pool: Pool) {}

  prepare(sql: string) {
    return new PostgresStatement(this.pool, sql)
  }

  async batch(statements: DatabaseStatement[]) {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const results = []
      for (const statement of statements) {
        if (!(statement instanceof PostgresStatement)) throw new Error('Unsupported statement in PostgreSQL batch')
        results.push(await statement.executeWith(client))
      }
      await client.query('COMMIT')
      return results
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }
}

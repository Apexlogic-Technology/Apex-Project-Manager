import { expect, test } from 'vitest'

import { actionFor, entityLabel, titleOf, unwrap } from '../src/worker/audit'
import { csvCell, toCsv } from '../src/worker/routes/export'

test('CSV cells are quoted only when they need to be', () => {
  expect(csvCell(null)).toBe('')
  expect(csvCell(undefined)).toBe('')
  expect(csvCell('plain')).toBe('plain')
  expect(csvCell(42)).toBe('42')
  expect(csvCell('with, comma')).toBe('"with, comma"')
  expect(csvCell('say "hi"')).toBe('"say ""hi"""')
  expect(csvCell('two\nlines')).toBe('"two\nlines"')
})

test('CSV tables keep column order and end with a newline', () => {
  const csv = toCsv(
    [
      { key: 'name', header: 'Name' },
      { key: 'note', header: 'Note' },
    ],
    [
      { name: 'Ada', note: 'a,b' },
      { name: 'Grace', note: null },
    ],
  )
  expect(csv).toBe('Name,Note\nAda,"a,b"\nGrace,\n')
  expect(toCsv([{ key: 'name', header: 'Name' }], [])).toBe('Name\n')
})

test('audit entries describe the route and the record', () => {
  expect(entityLabel('documents')).toBe('document')
  expect(entityLabel('items')).toBe('backlog item')
  expect(entityLabel('sprints')).toBe('sprint')
  expect(entityLabel('unknowns')).toBe('unknown')
  expect(entityLabel('')).toBe('record')

  expect(actionFor('POST', null)).toBe('created')
  expect(actionFor('POST', { status: 'signed' })).toBe('signed off')
  expect(actionFor('PATCH', { status: 'active' })).toBe('started')
  expect(actionFor('PATCH', {})).toBe('updated')
  expect(actionFor('DELETE', null)).toBe('deleted')

  expect(unwrap({ document: { id: 'd1', title: 'SOW' } })).toEqual({ id: 'd1', title: 'SOW' })
  expect(unwrap({ ok: true })).toEqual({ ok: true })
  expect(unwrap(null)).toEqual({})

  expect(titleOf({ title: '  Charter  ' })).toBe('Charter')
  expect(titleOf({ name: 'Client' })).toBe('Client')
  expect(titleOf({ email: 'a@b.co' })).toBe('a@b.co')
  expect(titleOf({ id: 'x' })).toBeNull()
})

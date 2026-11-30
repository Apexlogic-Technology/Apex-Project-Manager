import { expect, test } from 'vitest'

import { preparePlaceholders } from '../src/worker/postgres'

test('converts only SQL parameter placeholders', () => {
  expect(preparePlaceholders(`SELECT ?, '?' AS literal, "?" AS identifier -- ?
    /* ? */ WHERE value = ?`)).toBe(`SELECT $1, '?' AS literal, "?" AS identifier -- ?
    /* ? */ WHERE value = $2`)
})

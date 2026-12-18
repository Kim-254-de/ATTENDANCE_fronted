import { describe, expect, it } from 'vitest'
import { columnFor, importKind, type ImportColumn } from './importColumns'

const columns: ImportColumn[] = [
  { key: 'unit_code', label: 'Unit code', aliases: ['Course code'] },
  { key: 'unit_title', label: 'Unit title', aliases: ['Course title'] },
]

describe('the file picked', () => {
  it.each([['units.xlsx', 'spreadsheet'], ['units.csv', 'text'], ['units.txt', 'text']])('reads %s as %s', (name, kind) => {
    expect(importKind({ name, type: '' })).toEqual({ kind })
  })

  it.each([
    ['ALLOCATION V1.DOCX', /Upload allocation document/], ['allocation.pdf', /Upload allocation document/],
    ['old.xls', /Excel Workbook/], ['photo.png', /can't be imported/],
  ])('explains why %s is not read here', (name, message) => {
    const how = importKind({ name, type: '' })
    expect('message' in how && how.message).toMatch(message)
  })
})

it('matches headings by key, label or alias', () => {
  expect(columnFor('COURSE  CODE', columns)?.key).toBe('unit_code')
  expect(columnFor('unit_title', columns)?.key).toBe('unit_title')
  expect(columnFor('Phone', columns)).toBeUndefined()
})

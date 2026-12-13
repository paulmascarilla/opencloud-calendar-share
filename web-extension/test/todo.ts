// Unit tests of the task (VTODO) helpers (no server): pnpm test:unit
import assert from 'node:assert/strict'
import { ConflictError } from '../src/dav'
import { compareTodos, completedTodoIcs, draftOf, isOverdue, newTodoIcs, parseTodo, TodoDraft, TodoItem, updatedTodoIcs } from '../src/todo'

const draft = (over: Partial<TodoDraft> = {}): TodoDraft => ({
  listHref: '/caldav/u/def-tasks/', title: 'Milk', notes: '', due: null, dueAllDay: true, priority: null, ...over })
const parse = (ics: string) => parseTodo(ics, '/caldav/u/def-tasks/x.ics', '"e"', '/caldav/u/def-tasks/')!

// 1. a new task is open, with what the draft holds
let ics = newTodoIcs(draft({ notes: '2 l, organic', due: new Date(2026, 9, 22), priority: 'high' }), 'uid-1')
let todo = parse(ics)
assert.deepEqual(
  [todo.uid, todo.title, todo.notes, todo.due, todo.done, todo.priority, todo.recurring],
  ['uid-1', 'Milk', '2 l, organic', '2026-10-22', false, 'high', false]
)
assert.match(ics, /STATUS:NEEDS-ACTION/)
assert.match(ics, /DUE;VALUE=DATE:20261022/)
assert.match(ics, /PRIORITY:1/)
console.log('ok new task')

// 2. completing and reopening
ics = completedTodoIcs(ics, true)
todo = parse(ics)
assert.equal(todo.done, true)
assert.ok(todo.completedAt)
assert.match(ics, /STATUS:COMPLETED/)
assert.match(ics, /PERCENT-COMPLETE:100/)
ics = completedTodoIcs(ics, false)
todo = parse(ics)
assert.equal(todo.done, false)
assert.equal(todo.completedAt, null)
assert.doesNotMatch(ics, /COMPLETED:|PERCENT-COMPLETE/)
console.log('ok complete and reopen')

// 3. an edit changes only what the user changed, and keeps what other apps wrote
const foreign = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//other//app//EN',
  'BEGIN:VTODO', 'UID:uid-2', 'SUMMARY:Bread', 'DESCRIPTION:Whole wheat', 'CATEGORIES:Shopping',
  'RELATED-TO:parent-uid', 'X-APPLE-SORT-ORDER:12', 'DTSTART:20261020T080000Z', 'DUE:20261021T170000Z',
  'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', 'DESCRIPTION:Bread', 'END:VALARM',
  'END:VTODO', 'END:VCALENDAR', ''
].join('\r\n')
const base = draft({ title: 'Bread', notes: 'Whole wheat', due: new Date('2026-10-21T17:00:00Z'), dueAllDay: false })
ics = updatedTodoIcs(foreign, { ...base, title: 'Bread (2)' }, base)
todo = parse(ics)
assert.deepEqual([todo.title, todo.notes, todo.due], ['Bread (2)', 'Whole wheat', '2026-10-21T17:00:00.000Z'])
for (const kept of ['CATEGORIES:Shopping', 'RELATED-TO:parent-uid', 'X-APPLE-SORT-ORDER:12', 'BEGIN:VALARM', 'DTSTART:20261020T080000Z']) {
  assert.ok(ics.includes(kept), kept)
}
assert.match(ics, /SEQUENCE:0/)
console.log('ok edit keeps foreign properties')

// 3b. someone else changed the task while it was open in the editor: other fields merge, the same field conflicts
assert.deepEqual(draftOf(parse(foreign)), base)
const theirs = updatedTodoIcs(foreign, { ...base, title: 'Rye bread' }, base)
todo = parse(updatedTodoIcs(completedTodoIcs(theirs, true), { ...base, notes: 'Sliced' }, base))
assert.deepEqual([todo.title, todo.notes, todo.done], ['Rye bread', 'Sliced', true])
assert.throws(() => updatedTodoIcs(theirs, { ...base, title: 'White bread' }, base), ConflictError)
assert.equal(parse(updatedTodoIcs(theirs, { ...base, title: 'Rye bread' }, base)).title, 'Rye bread')
const others: [Partial<TodoDraft>, Partial<TodoDraft>][] = [
  [{ notes: 'Sliced' }, { notes: 'Seeded' }],
  [{ due: new Date(2026, 9, 22), dueAllDay: true }, { due: null, dueAllDay: true }],
  [{ priority: 'high' }, { priority: 'low' }]
]
for (const [first, second] of others) {
  const changed = updatedTodoIcs(foreign, { ...base, ...first }, base)
  assert.throws(() => updatedTodoIcs(changed, { ...base, ...second }, base), ConflictError)
}
console.log('ok concurrent edits')

// 4. a due date before DTSTART drops DTSTART (RFC 5545: DUE after DTSTART); clearing the due date
ics = updatedTodoIcs(foreign, { ...base, due: new Date(2026, 9, 19), dueAllDay: true }, base)
assert.match(ics, /DUE;VALUE=DATE:20261019/)
assert.doesNotMatch(ics, /DTSTART/)
ics = updatedTodoIcs(foreign, { ...base, due: null }, base)
assert.equal(parse(ics).due, null)
assert.match(ics, /DTSTART:20261020T080000Z/)
console.log('ok due date and DTSTART')

// 5. STATUS-less COMPLETED, CANCELLED, priorities, repeating tasks
const todoWith = (...lines: string[]) =>
  parse(['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VTODO', 'UID:u', ...lines, 'END:VTODO', 'END:VCALENDAR'].join('\r\n'))
assert.equal(todoWith('COMPLETED:20261020T080000Z').done, true)
assert.equal(todoWith('STATUS:CANCELLED').done, true)
assert.equal(todoWith('STATUS:IN-PROCESS').done, false)
assert.deepEqual(
  ['PRIORITY:0', 'PRIORITY:3', 'PRIORITY:5', 'PRIORITY:7'].map((p) => todoWith(p).priority),
  [null, 'high', 'medium', 'low']
)
assert.equal(todoWith('RRULE:FREQ=WEEKLY').recurring, true)
console.log('ok status, priority, repeat')

// 6. order: open by due date (none last), then priority, then oldest; completed last, latest first
const item = (title: string, over: Partial<TodoItem> = {}): TodoItem => ({
  href: title, etag: '', listHref: '', uid: title, title, notes: '', due: null, done: false, completedAt: null,
  priority: null, recurring: false, createdAt: null, ...over })
const sorted = [
  item('done-early', { done: true, completedAt: '2026-10-01T00:00:00Z' }),
  item('no-due-low', { priority: 'low' }),
  item('due-late', { due: '2026-10-30' }),
  item('done-late', { done: true, completedAt: '2026-10-05T00:00:00Z' }),
  item('no-due-high', { priority: 'high' }),
  item('due-early', { due: '2026-10-20T08:00:00.000Z' })
].sort(compareTodos).map((t) => t.title)
assert.deepEqual(sorted, ['due-early', 'due-late', 'no-due-high', 'no-due-low', 'done-late', 'done-early'])
console.log('ok order')

// 7. overdue: a date-only due date lasts the whole day
assert.equal(isOverdue('2026-10-20', new Date(2026, 9, 20, 23, 0)), false)
assert.equal(isOverdue('2026-10-20', new Date(2026, 9, 21, 0, 0)), true)
assert.equal(isOverdue('2026-10-20T08:00:00.000Z', new Date('2026-10-20T08:00:01Z')), true)
console.log('ok all task tests passed')

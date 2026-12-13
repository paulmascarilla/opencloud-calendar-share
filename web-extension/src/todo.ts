// Pure VTODO helpers (no OpenCloud dependency), unit-testable under Node.
import ICAL from 'ical.js'
import { ConflictError } from './dav'

/** iCalendar PRIORITY grouped as task apps show it: 1–4 high, 5 medium, 6–9 low, 0 or none. */
export type Priority = 'high' | 'medium' | 'low' | null

export interface TodoItem {
  href: string
  etag: string
  /** The task list (collection) holding it */
  listHref: string
  uid: string
  title: string
  notes: string
  /** YYYY-MM-DD (date only) or ISO date-time (UTC), null without a due date */
  due: string | null
  done: boolean
  /** ISO date-time (UTC) of completion, when known */
  completedAt: string | null
  priority: Priority
  /** Repeats (RRULE / RDATE): completing it completes the whole series */
  recurring: boolean
  /** ISO date-time (UTC) of creation, when known */
  createdAt: string | null
}

export interface TodoDraft {
  listHref: string
  title: string
  notes: string
  due: Date | null
  /** The due date has no time of day */
  dueAllDay: boolean
  priority: Priority
}

/** What iCalendar PRIORITY value each choice is written as. */
const PRIORITY_VALUES: Record<Exclude<Priority, null>, number> = { high: 1, medium: 5, low: 9 }

/** Reads the task of one stored object; null if it holds none. */
export function parseTodo(ics: string, href: string, etag: string, listHref: string): TodoItem | null {
  const vcalendar = new ICAL.Component(ICAL.parse(ics))
  registerTimezones(vcalendar)
  const vtodo = masterTodo(vcalendar)
  if (!vtodo) return null
  const due = vtodo.getFirstPropertyValue('due') as ICAL.Time | null
  const completed = vtodo.getFirstPropertyValue('completed') as ICAL.Time | null
  const created = vtodo.getFirstPropertyValue('created') as ICAL.Time | null
  return {
    href,
    etag,
    listHref,
    uid: String(vtodo.getFirstPropertyValue('uid') ?? ''),
    title: text(vtodo, 'summary'),
    notes: text(vtodo, 'description'),
    due: due ? isoOf(due) : null,
    done: isDone(vtodo),
    completedAt: completed ? completed.toJSDate().toISOString() : null,
    priority: priorityOf(Number(vtodo.getFirstPropertyValue('priority') ?? 0)),
    recurring: vtodo.hasProperty('rrule') || vtodo.hasProperty('rdate'),
    createdAt: created ? created.toJSDate().toISOString() : null
  }
}

/** What the editor starts from for an existing task. */
export function draftOf(todo: TodoItem): TodoDraft {
  return {
    listHref: todo.listHref,
    title: todo.title,
    notes: todo.notes,
    due: todo.due ? dueDate(todo.due) : null,
    dueAllDay: !todo.due || todo.due.length === 10,
    priority: todo.priority
  }
}

export function newTodoIcs(draft: TodoDraft, uid: string) {
  const vcalendar = new ICAL.Component(['vcalendar', [], []])
  vcalendar.addPropertyWithValue('prodid', '-//OpenCloud//calendar//FR')
  vcalendar.addPropertyWithValue('version', '2.0')
  const vtodo = new ICAL.Component('vtodo')
  vtodo.addPropertyWithValue('uid', uid)
  const now = ICAL.Time.now()
  vtodo.addPropertyWithValue('created', now)
  vtodo.addPropertyWithValue('dtstamp', now)
  vtodo.addPropertyWithValue('last-modified', now)
  vtodo.addPropertyWithValue('status', 'NEEDS-ACTION')
  vcalendar.addSubcomponent(vtodo)
  setText(vtodo, 'summary', draft.title)
  setText(vtodo, 'description', draft.notes)
  setDue(vtodo, draft.due, draft.dueAllDay)
  setPriority(vtodo, draft.priority)
  return vcalendar.toString()
}

/** The fields of a task the user edits, and how to tell whether two drafts hold the same value. */
const sameField = {
  title: (a: TodoDraft, b: TodoDraft) => a.title === b.title,
  notes: (a: TodoDraft, b: TodoDraft) => a.notes === b.notes,
  due: (a: TodoDraft, b: TodoDraft) => a.due?.getTime() === b.due?.getTime() && a.dueAllDay === b.dueAllDay,
  priority: (a: TodoDraft, b: TodoDraft) => a.priority === b.priority
}

/**
 * Applies to the stored object what changed between ``base`` (the task as the user saw it) and ``draft``.
 * Fields the user left alone keep the stored values, and properties the app does not know (alarms, categories,
 * subtask links…) are kept. Throws ConflictError if a field the user changed was given another value in the stored
 * object since ``base``.
 */
export function updatedTodoIcs(ics: string, draft: TodoDraft, base: TodoDraft) {
  const current = parseTodo(ics, '', '', base.listHref)
  if (!current) throw new Error('no VTODO')
  const stored = draftOf(current)
  const changed = (field: keyof typeof sameField) => {
    const same = sameField[field]
    if (same(draft, base)) return false
    if (!same(stored, base) && !same(stored, draft)) throw new ConflictError(`${field} changed somewhere else`)
    return true
  }
  return edit(ics, (vtodo) => {
    if (changed('title')) setText(vtodo, 'summary', draft.title)
    if (changed('notes')) setText(vtodo, 'description', draft.notes)
    if (changed('due')) setDue(vtodo, draft.due, draft.dueAllDay)
    if (changed('priority')) setPriority(vtodo, draft.priority)
  })
}

/** Marks the task completed (STATUS, COMPLETED, PERCENT-COMPLETE), or open again. */
export function completedTodoIcs(ics: string, done: boolean) {
  return edit(ics, (vtodo) => {
    if (done === isDone(vtodo)) return
    if (done) {
      vtodo.updatePropertyWithValue('status', 'COMPLETED')
      vtodo.updatePropertyWithValue('completed', ICAL.Time.now())
      vtodo.updatePropertyWithValue('percent-complete', 100)
    } else {
      vtodo.updatePropertyWithValue('status', 'NEEDS-ACTION')
      vtodo.removeAllProperties('completed')
      vtodo.removeAllProperties('percent-complete')
    }
  })
}

/** Changes the master VTODO, then stamps it as modified. */
function edit(ics: string, change: (vtodo: ICAL.Component) => void) {
  const vcalendar = new ICAL.Component(ICAL.parse(ics))
  registerTimezones(vcalendar)
  const vtodo = masterTodo(vcalendar)
  if (!vtodo) throw new Error('no VTODO')
  change(vtodo)
  const now = ICAL.Time.now()
  vtodo.updatePropertyWithValue('dtstamp', now)
  vtodo.updatePropertyWithValue('last-modified', now)
  const sequence = Number(vtodo.getFirstPropertyValue('sequence') ?? -1)
  vtodo.updatePropertyWithValue('sequence', sequence + 1)
  return vcalendar.toString()
}

/** The VTODO that is not an override of a repeating task (or the first VTODO). */
function masterTodo(vcalendar: ICAL.Component) {
  const todos = vcalendar.getAllSubcomponents('vtodo')
  return todos.find((t) => !t.hasProperty('recurrence-id')) ?? todos[0] ?? null
}

/** CANCELLED counts as done: there is nothing left to do. */
function isDone(vtodo: ICAL.Component) {
  const status = text(vtodo, 'status').toUpperCase()
  return status === 'COMPLETED' || status === 'CANCELLED' || (!status && vtodo.hasProperty('completed'))
}

function priorityOf(value: number): Priority {
  if (value >= 1 && value <= 4) return 'high'
  if (value === 5) return 'medium'
  if (value >= 6 && value <= 9) return 'low'
  return null
}

function setPriority(vtodo: ICAL.Component, priority: Priority) {
  if (priority) vtodo.updatePropertyWithValue('priority', PRIORITY_VALUES[priority])
  else vtodo.removeAllProperties('priority')
}

/** DUE as a date, or a date-time in UTC. A DTSTART after it, or a DURATION (exclusive with DUE), goes. */
function setDue(vtodo: ICAL.Component, due: Date | null, allDay: boolean) {
  vtodo.removeAllProperties('due')
  vtodo.removeAllProperties('duration')
  if (!due) return
  const time = allDay
    ? ICAL.Time.fromData({ year: due.getFullYear(), month: due.getMonth() + 1, day: due.getDate(), isDate: true })
    : ICAL.Time.fromJSDate(due, true)
  const start = vtodo.getFirstPropertyValue('dtstart') as ICAL.Time | null
  if (start && (start.isDate !== time.isDate || start.compare(time) > 0)) vtodo.removeAllProperties('dtstart')
  const prop = new ICAL.Property('due', vtodo)
  prop.resetType(time.isDate ? 'date' : 'date-time')
  prop.setValue(time)
  vtodo.addProperty(prop)
}

/** Unexpanded objects keep local times + VTIMEZONE: teach ical.js the zones. */
function registerTimezones(vcalendar: ICAL.Component) {
  for (const vtimezone of vcalendar.getAllSubcomponents('vtimezone')) {
    const tzid = vtimezone.getFirstPropertyValue('tzid') as string
    if (tzid && !ICAL.TimezoneService.has(tzid)) ICAL.TimezoneService.register(vtimezone)
  }
}

function isoOf(time: ICAL.Time) {
  return time.isDate ? time.toString() : time.toJSDate().toISOString()
}

function text(vtodo: ICAL.Component, name: string) {
  return String(vtodo.getFirstPropertyValue(name) ?? '')
}

function setText(vtodo: ICAL.Component, name: string, value: string) {
  if (value.trim()) vtodo.updatePropertyWithValue(name, value)
  else vtodo.removeAllProperties(name)
}

/** When ``due`` is over, as of ``now``: a date-only due date lasts the whole day. */
export function isOverdue(due: string, now = new Date()) {
  if (due.length === 10) {
    const [y, m, d] = due.split('-').map(Number)
    return new Date(y, m - 1, d + 1).getTime() <= now.getTime()
  }
  return new Date(due).getTime() <= now.getTime()
}

/** A due date as a local Date (date-only values at midnight). */
export function dueDate(due: string) {
  if (due.length === 10) {
    const [y, m, d] = due.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  return new Date(due)
}

const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2, none: 3 }

/**
 * Open tasks first: the earliest due date, then those without one; by priority, then the oldest first.
 * Completed tasks after them, the most recently completed first.
 */
export function compareTodos(a: TodoItem, b: TodoItem) {
  if (a.done !== b.done) return a.done ? 1 : -1
  if (a.done) return (b.completedAt ?? '').localeCompare(a.completedAt ?? '')
  if (a.due !== b.due) {
    if (!a.due) return 1
    if (!b.due) return -1
    return dueDate(a.due).getTime() - dueDate(b.due).getTime()
  }
  const priority = PRIORITY_RANK[a.priority ?? 'none'] - PRIORITY_RANK[b.priority ?? 'none']
  if (priority) return priority
  return (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.title.localeCompare(b.title)
}

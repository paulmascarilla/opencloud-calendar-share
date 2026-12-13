<template>
  <div class="ext:flex ext:h-full ext:min-h-0 ext:bg-role-surface">
    <aside
      :class="[
        'ext:w-64 ext:shrink-0 ext:overflow-y-auto ext:p-4 ext:border-r ext:border-role-outline-variant ext:bg-role-surface-container-low',
        sidebarOpen ? 'ext:block' : 'ext:hidden ext:md:block'
      ]"
    >
      <calendar-list
        component="VTODO"
        :calendars="lists"
        :hidden="hidden"
        :owners="owners"
        :sharing-query="{ from: 'tasks' }"
        @toggle="toggleList"
        @create="creatingList = true"
        @edit="(list) => (editingList = list)"
        @leave="leaveList"
      />
    </aside>

    <div class="ext:flex ext:flex-col ext:flex-1 ext:min-w-0 ext:px-4 ext:md:px-6 ext:py-4 ext:gap-4 ext:overflow-y-auto">
      <div class="ext:flex ext:flex-col ext:gap-3">
        <div class="ext:flex ext:flex-wrap ext:items-center ext:gap-3">
          <oc-button
            appearance="raw"
            class="ext:md:hidden"
            :aria-label="$gettext('Show task lists')"
            @click="sidebarOpen = !sidebarOpen"
          >
            <oc-icon name="menu" />
          </oc-button>
          <h1 class="ext:m-0 ext:text-2xl ext:font-semibold ext:flex-1">{{ $gettext('Tasks') }}</h1>
          <oc-search-bar
            class="search ext:w-full ext:sm:w-72"
            :label="$gettext('Search tasks')"
            :placeholder="$gettext('Search tasks')"
            :small="true"
            :type-ahead="true"
            :is-filter="true"
            :button-hidden="true"
            @search="onSearch"
          />
          <oc-button appearance="filled" :disabled="!writableLists.length" @click="openNew">
            <oc-icon name="add" size="small" />
            {{ $gettext('New task') }}
          </oc-button>
        </div>
        <div class="ext:flex ext:flex-wrap ext:items-center ext:gap-x-6 ext:gap-y-2">
          <filter-tabs v-model="filter" :tabs="tabs" :label="$gettext('Show')" />
          <div class="ext:inline-flex ext:items-center ext:gap-2">
            <span class="ext:text-sm" aria-hidden="true">{{ $gettext('Sort') }}</span>
            <filter-tabs v-model="sortMode" :tabs="sortTabs" :label="$gettext('Sort')" />
          </div>
        </div>
      </div>

      <oc-notification-message
        v-if="loadError"
        status="danger"
        :title="$gettext('Could not load your task lists')"
        :message="loadError"
      />

      <div v-if="!loaded && !loadError" class="ext:flex ext:justify-center ext:py-12">
        <oc-spinner size="medium" :aria-label="$gettext('Loading tasks')" />
      </div>
      <p v-else-if="loaded && !lists.length" class="ext:text-role-on-surface-variant">
        {{ $gettext('You have no task list yet. Create one in the sidebar.') }}
      </p>
      <p v-else-if="loaded && !groups.length" class="ext:text-role-on-surface-variant">
        {{ search ? $gettext('No task matches your search.') : $gettext('All task lists are hidden.') }}
      </p>

      <section
        v-for="group in groups"
        :key="group.list.href"
        class="ext:rounded-xl ext:border ext:border-role-outline-variant ext:bg-role-surface"
        :aria-label="group.list.name"
      >
        <header class="ext:flex ext:items-center ext:gap-2 ext:px-4 ext:py-3 ext:border-b ext:border-role-outline-variant">
          <span class="dot" :style="{ backgroundColor: group.list.color }" />
          <h2 class="ext:m-0 ext:text-sm ext:font-semibold ext:uppercase ext:tracking-wide ext:truncate">
            {{ group.list.name }}
          </h2>
          <span class="count ext:text-xs ext:font-semibold ext:px-1.5 ext:rounded">{{ group.open }}</span>
          <span
            v-if="owners[group.list.href]"
            class="ext:text-xs ext:text-role-on-surface-variant ext:truncate"
          >
            {{ $gettext('by %{name}', { name: displayName(owners[group.list.href]) }) }}
          </span>
          <span class="ext:flex-1" />
          <oc-button
            v-if="group.list.writable && group.completed.length"
            appearance="raw"
            size="small"
            :disabled="clearing"
            @click="clearingList = group.list"
          >
            <oc-icon name="delete-bin" size="small" />
            {{ $gettext('Clear completed') }}
          </oc-button>
        </header>
        <p v-if="!group.items.length" class="ext:m-0 ext:px-4 ext:py-3 ext:text-sm ext:text-role-on-surface-variant">
          {{ filter === 'completed' ? $gettext('No completed task.') : $gettext('Nothing to do.') }}
        </p>
        <ul v-else class="ext:list-none ext:m-0 ext:p-0">
          <task-row
            v-for="todo in group.items"
            :key="todo.href"
            :todo="todo"
            :color="group.list.color"
            :writable="group.list.writable"
            :busy="pending.has(todo.href)"
            :movable="canMove(group.list, todo)"
            :dragging="drag?.href === todo.href"
            @toggle="(done) => setDone(todo, done)"
            @open="openTodo(todo)"
            @delete="deleteTodo(todo)"
            @drag-start="(event) => startDrag(group.list, todo, event)"
            @move-by="(delta) => moveBy(group.list, todo, delta)"
          />
        </ul>
      </section>
    </div>

    <calendar-create-modal
      v-if="creatingList"
      component="VTODO"
      @created="onListCreated"
      @close="creatingList = false"
    />
    <calendar-settings-modal
      v-if="editingList"
      component="VTODO"
      :calendar="editingList"
      @saved="onListChanged"
      @deleted="onListDeleted(editingList.href)"
      @close="editingList = null"
    />
    <task-editor
      v-if="editor"
      :key="editor.key"
      :todo="editor.todo"
      :initial="editor.initial"
      :lists="editor.readOnly ? lists : writableLists"
      :read-only="editor.readOnly"
      :saving="saving"
      @save="saveFromEditor"
      @delete="deleteFromEditor"
      @close="editor = null"
    />
    <oc-modal
      v-if="clearingList"
      :title="$gettext('Clear completed tasks?')"
      :message="clearText"
      :button-confirm-text="$gettext('Delete')"
      :is-loading="clearing"
      @confirm="clearCompleted"
      @cancel="clearingList = null"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMessages } from '@opencloud-eu/web-pkg'
import { useGettext } from 'vue3-gettext'
import { CalendarSource, ConflictError, TodoDraft, TodoItem, useCaldav } from '../composables/useCaldav'
import { apiErrorMessage, Share, useCalshare } from '../composables/useCalshare'
import { useUserDirectory } from '../composables/useUserDirectory'
import { useAutoRefresh } from '../composables/useAutoRefresh'
import { compareTodos, dueDate, reorder, SortMode } from '../todo'
import CalendarList from '../components/CalendarList.vue'
import CalendarCreateModal from '../components/CalendarCreateModal.vue'
import CalendarSettingsModal from '../components/CalendarSettingsModal.vue'
import FilterTabs from '../components/FilterTabs.vue'
import TaskEditor from '../components/TaskEditor.vue'
import TaskRow from '../components/TaskRow.vue'

type Filter = 'open' | 'completed' | 'all'

const HIDDEN_KEY = 'calendar.hiddenTaskLists'
const LAST_LIST_KEY = 'calendar.lastTaskList'
const SORT_KEY = 'calendar.taskSort'
const REFRESH_MS = 15_000

const { $gettext, $ngettext } = useGettext()
const { showMessage, showErrorMessage } = useMessages()
const caldav = useCaldav()
const calshare = useCalshare()
const { displayName } = useUserDirectory()

const lists = ref<CalendarSource[]>([])
/** list href -> owner user id, for lists shared with the current user */
const owners = ref<Record<string, string>>({})
const hidden = ref<string[]>(readStorage(HIDDEN_KEY, []))
/** Tasks per list href */
const todos = ref<Record<string, TodoItem[]>>({})
const ctags = new Map<string, string>()
const filter = ref<Filter>('open')
const sortMode = ref<SortMode>(readStorage(SORT_KEY, 'due'))
const search = ref('')
const loaded = ref(false)
const loadError = ref('')
const sidebarOpen = ref(false)
const creatingList = ref(false)
const editingList = ref<CalendarSource | null>(null)
const clearingList = ref<CalendarSource | null>(null)
const clearing = ref(false)
const saving = ref(false)
/** Tasks being written: their checkbox waits */
const pending = ref(new Set<string>())
const editor = ref<{ key: number; todo: TodoItem | null; initial: TodoDraft; readOnly: boolean } | null>(null)
/** A task being dragged, and the order of its list's open tasks (hrefs) as shown while dragging */
const drag = ref<{ listHref: string; href: string; order: string[] } | null>(null)

const writableLists = computed(() => lists.value.filter((l) => l.writable))
const tabs = computed(() => [
  { value: 'open' as Filter, label: $gettext('Open') },
  { value: 'completed' as Filter, label: $gettext('Completed') },
  { value: 'all' as Filter, label: $gettext('All') }
])
const sortTabs = computed(() => [
  { value: 'manual' as SortMode, label: $gettext('My order') },
  { value: 'due' as SortMode, label: $gettext('Due date') }
])

const groups = computed(() => {
  const q = normalize(search.value)
  return lists.value
    .filter((list) => !hidden.value.includes(list.href))
    .map((list) => {
      const all = todos.value[list.href] ?? []
      const items = all
        .filter((t) => (filter.value === 'open' ? !t.done : filter.value === 'completed' ? t.done : true))
        .filter((t) => !q || normalize(`${t.title} ${t.notes}`).includes(q))
        .sort((a, b) => compareTodos(a, b, sortMode.value))
      const dragged = drag.value?.listHref === list.href ? drag.value.order : null
      if (dragged) items.sort((a, b) => rank(dragged, a) - rank(dragged, b))
      return { list, items, open: all.filter((t) => !t.done).length, completed: all.filter((t) => t.done) }
    })
    // While searching, lists without a match are left out.
    .filter((group) => !q || group.items.length)
})

const clearText = computed(() => {
  const list = clearingList.value
  if (!list) return ''
  const n = (todos.value[list.href] ?? []).filter((t) => t.done).length
  return $ngettext(
    '%{n} completed task is deleted from “%{name}”, here and in your CalDAV apps.',
    '%{n} completed tasks are deleted from “%{name}”, here and in your CalDAV apps.',
    n,
    { n: String(n), name: list.name }
  )
})

// --- loading ---------------------------------------------------------------------------

/** What requires reloading the lists; ctags are tracked separately. */
function signature(list: CalendarSource[]) {
  return list.map((c) => `${c.href}|${c.name}|${c.color}|${c.writable}`).sort().join('\n')
}

async function loadLists(found?: CalendarSource[]) {
  try {
    const [all, incoming] = await Promise.all([
      found ? Promise.resolve(found) : caldav.listCalendars('VTODO'),
      // Sharing metadata is optional: the lists still work if the sidecar is down.
      calshare.listIncoming().catch((): Share[] => [])
    ])
    const ownersByHref: Record<string, string> = {}
    for (const share of incoming) {
      const list = all.find((c) => c.id === share.mount)
      if (list) ownersByHref[list.href] = share.owner
    }
    owners.value = ownersByHref
    // Own lists first, then shared ones.
    lists.value = [...all].sort((a, b) => Number(!!ownersByHref[a.href]) - Number(!!ownersByHref[b.href]))
    const kept: Record<string, TodoItem[]> = {}
    for (const list of lists.value) if (todos.value[list.href]) kept[list.href] = todos.value[list.href]
    todos.value = kept
    await Promise.all(lists.value.map(loadTodos))
    loadError.value = ''
  } catch (error) {
    loadError.value = (error as Error).message
    throw error
  } finally {
    loaded.value = true
  }
}

async function loadTodos(list: CalendarSource) {
  try {
    // Lists load in parallel: copy the others' tasks only once ours are here, or the last one to answer wins.
    const items = await caldav.fetchTodos(list)
    todos.value = { ...todos.value, [list.href]: items }
    ctags.set(list.href, list.ctag)
  } catch (error) {
    console.warn(`calendar: cannot read ${list.href}`, error)
  }
}

/** One PROPFIND: reload only the lists whose content changed (ctag). */
async function checkForChanges() {
  const found = await caldav.listCalendars('VTODO')
  if (signature(found) !== signature(lists.value)) {
    await loadLists(found)
    return
  }
  await Promise.all(
    found.filter((list) => ctags.get(list.href) !== list.ctag).map((list) => loadTodos(list))
  )
}

const { refreshNow } = useAutoRefresh(checkForChanges, {
  intervalMs: REFRESH_MS,
  paused: () => pending.value.size > 0 || saving.value || clearing.value || !!drag.value
})

/** After our own change to a list: re-read it, and its ctag with it. */
async function reload(listHref: string) {
  const found = await caldav.listCalendars('VTODO')
  const list = found.find((l) => l.href === listHref)
  if (list) await loadTodos(list)
}

// --- lists -----------------------------------------------------------------------------

function toggleList(href: string) {
  hidden.value = hidden.value.includes(href) ? hidden.value.filter((h) => h !== href) : [...hidden.value, href]
  writeStorage(HIDDEN_KEY, hidden.value)
}

async function onListCreated(href: string) {
  creatingList.value = false
  await refreshNow()
  if (writableLists.value.some((l) => l.href === href)) writeStorage(LAST_LIST_KEY, href)
}

async function onListChanged() {
  editingList.value = null
  await refreshNow()
}

async function onListDeleted(href: string) {
  editingList.value = null
  if (hidden.value.includes(href)) {
    hidden.value = hidden.value.filter((h) => h !== href)
    writeStorage(HIDDEN_KEY, hidden.value)
  }
  await refreshNow()
}

/** Hides a list shared with the user, as declining it does; it can be accepted again from sharing. */
async function leaveList(list: CalendarSource) {
  try {
    await calshare.respond(list.id, false)
    showMessage({
      title: $gettext('“%{name}” removed from your task lists', { name: list.name }),
      desc: $gettext('You can add it back from Manage sharing.')
    })
    await refreshNow()
  } catch (error) {
    showErrorMessage({
      title: $gettext('Could not remove the task list'),
      desc: apiErrorMessage(error),
      errors: [error as Error]
    })
  }
}

/** For new tasks: the list used last, else the default one (def-tasks), else any own list. */
function defaultList() {
  const writable = writableLists.value
  const own = writable.filter((l) => !owners.value[l.href])
  const last = readStorage<string>(LAST_LIST_KEY, '')
  return writable.find((l) => l.href === last) ?? own.find((l) => l.id === 'def-tasks') ?? own[0] ?? writable[0]
}

// --- tasks -----------------------------------------------------------------------------

async function setDone(todo: TodoItem, done: boolean) {
  if (pending.value.has(todo.href)) return
  pending.value = new Set(pending.value).add(todo.href)
  // Shown right away; the stored task follows.
  replaceTodo(todo, { ...todo, done, completedAt: done ? new Date().toISOString() : null })
  try {
    await caldav.setTodoDone(todo, done)
  } catch (error) {
    replaceTodo(todo, todo)
    reportError(error, $gettext('Could not update the task'), todo.listHref)
  } finally {
    const next = new Set(pending.value)
    next.delete(todo.href)
    pending.value = next
  }
  await reload(todo.listHref).catch(() => {})
}

async function deleteTodo(todo: TodoItem) {
  if (pending.value.has(todo.href)) return
  pending.value = new Set(pending.value).add(todo.href)
  try {
    await caldav.deleteEvent(todo.href, todo.etag)
    showMessage({ title: $gettext('Task deleted') })
  } catch (error) {
    reportError(error, $gettext('Could not delete the task'), todo.listHref)
  } finally {
    const next = new Set(pending.value)
    next.delete(todo.href)
    pending.value = next
  }
  await reload(todo.listHref).catch(() => {})
}

function replaceTodo(todo: TodoItem, next: TodoItem) {
  const items = todos.value[todo.listHref] ?? []
  todos.value = { ...todos.value, [todo.listHref]: items.map((t) => (t.href === todo.href ? next : t)) }
}

function draftOf(todo: TodoItem): TodoDraft {
  return {
    listHref: todo.listHref,
    title: todo.title,
    notes: todo.notes,
    due: todo.due ? dueDate(todo.due) : null,
    dueAllDay: !todo.due || todo.due.length === 10,
    priority: todo.priority
  }
}

function openNew() {
  const list = defaultList()
  editor.value = {
    key: Date.now(),
    todo: null,
    initial: { listHref: list?.href ?? '', title: '', notes: '', due: null, dueAllDay: true, priority: null },
    readOnly: false
  }
}

function openTodo(todo: TodoItem) {
  const list = lists.value.find((l) => l.href === todo.listHref)
  editor.value = { key: Date.now(), todo, initial: draftOf(todo), readOnly: !list?.writable }
}

async function saveFromEditor(draft: TodoDraft) {
  const current = editor.value
  if (!current) return
  saving.value = true
  try {
    if (current.todo) await caldav.updateTodo(current.todo, draft, current.initial)
    else await caldav.createTodo(draft)
    writeStorage(LAST_LIST_KEY, draft.listHref)
    editor.value = null
    showMessage({ title: current.todo ? $gettext('Task updated') : $gettext('Task created') })
    await Promise.all([...new Set([draft.listHref, current.initial.listHref])].filter(Boolean).map(reload))
  } catch (error) {
    reportError(error, $gettext('Could not save the task'), draft.listHref)
  } finally {
    saving.value = false
  }
}

async function deleteFromEditor() {
  const todo = editor.value?.todo
  if (!todo) return
  saving.value = true
  try {
    await caldav.deleteEvent(todo.href, todo.etag)
    editor.value = null
    showMessage({ title: $gettext('Task deleted') })
    await reload(todo.listHref)
  } catch (error) {
    reportError(error, $gettext('Could not delete the task'), todo.listHref)
  } finally {
    saving.value = false
  }
}

async function clearCompleted() {
  const list = clearingList.value
  if (!list || clearing.value) return
  clearing.value = true
  const done = (todos.value[list.href] ?? []).filter((t) => t.done)
  const results = await Promise.allSettled(done.map((t) => caldav.deleteEvent(t.href, t.etag)))
  const failed = results.filter((r) => r.status === 'rejected')
  clearing.value = false
  clearingList.value = null
  if (failed.length) {
    showErrorMessage({
      title: $gettext('Some completed tasks could not be deleted'),
      desc: $gettext('They were changed somewhere else in the meantime, or the list is no longer yours to change.'),
      errors: failed.map((r) => (r as PromiseRejectedResult).reason as Error)
    })
  } else {
    showMessage({ title: $gettext('Completed tasks cleared') })
  }
  await reload(list.href)
}

function reportError(error: unknown, title: string, listHref: string) {
  if (error instanceof ConflictError) {
    showErrorMessage({
      title,
      desc: $gettext('This task was changed somewhere else in the meantime. The list has been reloaded.'),
      errors: [error]
    })
  } else {
    showErrorMessage({ title, errors: [error as Error] })
  }
  reload(listHref).catch(() => {})
}

// --- order ------------------------------------------------------------------------------

/** Position in the dragged order; completed tasks stay after the open ones. */
function rank(order: string[], todo: TodoItem) {
  const i = order.indexOf(todo.href)
  return i < 0 ? order.length : i
}

/** Open tasks of a writable list move in the user's own order, while the whole list is shown. */
function canMove(list: CalendarSource, todo: TodoItem) {
  return sortMode.value === 'manual' && list.writable && !todo.done && !search.value && filter.value !== 'completed'
}

function openTodos(list: CalendarSource) {
  return (todos.value[list.href] ?? []).filter((t) => !t.done).sort((a, b) => compareTodos(a, b, 'manual'))
}

let dragRows: HTMLElement[] = []

function startDrag(list: CalendarSource, todo: TodoItem, event: PointerEvent) {
  if (drag.value || event.button !== 0) return
  event.preventDefault()
  const handle = event.currentTarget as HTMLElement
  const ul = handle.closest('ul')
  if (!ul) return
  dragRows = [...ul.querySelectorAll<HTMLElement>(':scope > li')]
  drag.value = { listHref: list.href, href: todo.href, order: openTodos(list).map((t) => t.href) }
  const before = [...drag.value.order]
  const move = (e: PointerEvent) => {
    if (!drag.value) return
    // The new place: after every other open task whose middle is above the pointer.
    const others = dragRows.filter((row) => row.dataset.href !== todo.href && before.includes(row.dataset.href!))
    const index = others.filter((row) => {
      const box = row.getBoundingClientRect()
      return box.top + box.height / 2 < e.clientY
    }).length
    const order = before.filter((h) => h !== todo.href)
    order.splice(index, 0, todo.href)
    drag.value = { ...drag.value, order }
  }
  const end = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    const order = drag.value?.order ?? before
    drag.value = null
    if (order.join() !== before.join()) saveOrder(list, order, todo.href)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
}

/** Keyboard: the arrow keys move the task one place up or down. */
async function moveBy(list: CalendarSource, todo: TodoItem, delta: number) {
  const order = openTodos(list).map((t) => t.href)
  const from = order.indexOf(todo.href)
  const to = from + delta
  if (from < 0 || to < 0 || to >= order.length) return
  order.splice(from, 1)
  order.splice(to, 0, todo.href)
  await saveOrder(list, order, todo.href)
  await nextTick()
  document.querySelector<HTMLElement>(`li[data-href="${CSS.escape(todo.href)}"] .handle`)?.focus()
}

/** Stores the order the user chose: shown right away, then written (usually to the moved task alone). */
async function saveOrder(list: CalendarSource, order: string[], movedHref: string) {
  const open = openTodos(list)
  const ordered = order.map((href) => open.find((t) => t.href === href)).filter((t): t is TodoItem => !!t)
  const writes = reorder(ordered, ordered.findIndex((t) => t.href === movedHref))
  if (!writes.length) return
  const places = new Map(writes.map((w) => [w.todo.href, w.sortOrder]))
  todos.value = {
    ...todos.value,
    [list.href]: (todos.value[list.href] ?? []).map((t) => (places.has(t.href) ? { ...t, sortOrder: places.get(t.href)! } : t))
  }
  pending.value = new Set([...pending.value, ...places.keys()])
  const results = await Promise.allSettled(writes.map((w) => caldav.setTodoSortOrder(w.todo, w.sortOrder)))
  const next = new Set(pending.value)
  places.forEach((_, href) => next.delete(href))
  pending.value = next
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
  if (failed) reportError(failed.reason, $gettext('Could not move the task'), list.href)
  else await reload(list.href).catch(() => {})
}

// --- search ----------------------------------------------------------------------------

function normalize(text: string) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
function onSearch(query: string) {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = query
  }, 200)
}

watch(sortMode, (mode) => writeStorage(SORT_KEY, mode))

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage unavailable (private mode…): preferences just aren't remembered
  }
}

onMounted(() => {
  loadLists().catch(() => {})
})

onBeforeUnmount(() => clearTimeout(searchTimer))
</script>

<style scoped>
.dot {
  display: inline-block;
  flex-shrink: 0;
  width: 0.65rem;
  height: 0.65rem;
  border-radius: 9999px;
}
.count {
  background: var(--oc-role-surface-container-high);
  color: var(--oc-role-on-surface-variant);
}
</style>

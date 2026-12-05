<template>
  <li
    class="task-row ext:flex ext:items-start ext:gap-3 ext:px-4 ext:py-2.5"
    :class="{ done: todo.done, dragging }"
    :data-href="todo.href"
  >
    <button
      v-if="movable"
      type="button"
      class="handle"
      :aria-label="$gettext('Move %{title}', { title })"
      :title="$gettext('Drag to move, or use the arrow keys')"
      @pointerdown="emit('dragStart', $event)"
      @keydown.up.prevent="emit('moveBy', -1)"
      @keydown.down.prevent="emit('moveBy', 1)"
    >
      <oc-icon name="draggable" size="small" />
    </button>
    <input
      type="checkbox"
      class="check"
      :style="{ '--check': color }"
      :checked="todo.done"
      :disabled="!writable || busy"
      :aria-label="todo.done ? $gettext('Mark %{title} as not done', { title }) : $gettext('Mark %{title} as done', { title })"
      :title="writable ? undefined : $gettext('Read only')"
      @change="emit('toggle', !todo.done)"
    />
    <button type="button" class="body ext:flex-1 ext:min-w-0 ext:text-left" @click="emit('open')">
      <span class="title ext:block ext:text-sm ext:break-words">{{ title }}</span>
      <span
        v-if="todo.due || todo.priority || todo.notes || todo.recurring"
        class="ext:flex ext:flex-wrap ext:items-center ext:gap-x-3 ext:gap-y-1 ext:mt-0.5 ext:text-xs ext:text-role-on-surface-variant"
      >
        <span v-if="todo.due" class="ext:inline-flex ext:items-center ext:gap-1" :class="{ overdue }">
          <oc-icon name="calendar-event" size="xsmall" />
          {{ dueText }}
        </span>
        <span v-if="todo.priority" class="priority ext:px-1.5 ext:rounded" :class="`priority-${todo.priority}`">
          {{ priorityText }}
        </span>
        <oc-icon v-if="todo.recurring" name="repeat" size="xsmall" :title="$gettext('Repeats')" />
        <oc-icon v-if="todo.notes" name="sticky-note" size="xsmall" :title="$gettext('Has notes')" />
      </span>
    </button>
    <button
      v-if="writable"
      type="button"
      class="delete"
      :disabled="busy"
      :aria-label="$gettext('Delete %{title}', { title })"
      :title="$gettext('Delete task')"
      @click="emit('delete')"
    >
      <oc-icon name="delete-bin" size="small" />
    </button>
  </li>
</template>

<script setup lang="ts">
import { computed, unref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { dueDate, isOverdue, TodoItem } from '../todo'

const props = defineProps<{
  todo: TodoItem
  color: string
  writable: boolean
  busy?: boolean
  /** Shows the handle that moves the task in its list */
  movable?: boolean
  /** Being dragged */
  dragging?: boolean
}>()
const emit = defineEmits<{
  (e: 'toggle', done: boolean): void
  (e: 'open'): void
  (e: 'delete'): void
  (e: 'dragStart', event: PointerEvent): void
  (e: 'moveBy', delta: number): void
}>()

const { $gettext, current } = useGettext()

const title = computed(() => props.todo.title || $gettext('(no title)'))
const overdue = computed(() => !props.todo.done && !!props.todo.due && isOverdue(props.todo.due))
const priorityText = computed(
  () => ({ high: $gettext('High'), medium: $gettext('Medium'), low: $gettext('Low') })[props.todo.priority!]
)

const dueText = computed(() => {
  const due = props.todo.due!
  const date = dueDate(due)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - today.getTime()) / 86_400_000)
  const locale = unref(current)
  const time = due.length > 10 ? date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : ''
  let day: string
  if (days === 0) day = $gettext('Today')
  else if (days === 1) day = $gettext('Tomorrow')
  else if (days === -1) day = $gettext('Yesterday')
  else {
    day = date.toLocaleDateString(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {})
    })
  }
  return time ? `${day} ${time}` : day
})
</script>

<style scoped>
.task-row + .task-row {
  border-top: 1px solid var(--oc-role-outline-variant);
}
.task-row.dragging {
  position: relative;
  z-index: 1;
  background: var(--oc-role-surface-container-high);
  box-shadow: 0 2px 8px rgb(0 0 0 / 0.15);
}
.handle {
  flex-shrink: 0;
  margin: 0 -0.5rem 0 -0.75rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--oc-role-on-surface-variant);
  cursor: grab;
  /* the pointer drags the task instead of scrolling the page */
  touch-action: none;
}
.dragging .handle {
  cursor: grabbing;
}
.handle:focus-visible {
  outline: 2px solid var(--oc-role-primary);
  outline-offset: 2px;
}
.check {
  appearance: none;
  flex-shrink: 0;
  width: 1.15rem;
  height: 1.15rem;
  margin: 0.1rem 0 0;
  border-radius: 9999px;
  border: 2px solid var(--check);
  cursor: pointer;
}
.check:checked {
  background: var(--check)
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-7' fill='none' stroke='white' stroke-width='2'/%3E%3C/svg%3E")
    center / 0.85rem no-repeat;
}
.check:disabled {
  cursor: default;
  opacity: 0.5;
}
.delete {
  flex-shrink: 0;
  align-self: center;
  padding: 0.25rem;
  border: 0;
  border-radius: 0.25rem;
  background: transparent;
  color: var(--oc-role-on-surface-variant);
  cursor: pointer;
}
.delete:hover {
  color: var(--oc-role-error);
}
.delete:disabled {
  cursor: default;
  opacity: 0.5;
}
.check:focus-visible,
.body:focus-visible,
.delete:focus-visible {
  outline: 2px solid var(--oc-role-primary);
  outline-offset: 2px;
}
.body {
  border: 0;
  padding: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.done .title {
  text-decoration: line-through;
  color: var(--oc-role-on-surface-variant);
}
.overdue {
  color: var(--oc-role-error);
  font-weight: 600;
}
.priority {
  background: var(--oc-role-surface-container-high);
  font-weight: 600;
}
.priority-high {
  background: color-mix(in srgb, var(--oc-role-error) 15%, transparent);
  color: var(--oc-role-error);
}
</style>

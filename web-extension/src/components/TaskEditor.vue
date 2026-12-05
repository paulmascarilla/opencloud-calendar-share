<template>
  <oc-modal
    :title="modalTitle"
    :button-confirm-text="$gettext('Save')"
    :button-confirm-disabled="!canSave"
    :hide-confirm-button="readOnly"
    :is-loading="saving"
    focus-trap-initial="#task-title"
    @confirm="save"
    @cancel="emit('close')"
  >
    <template #content>
      <form class="ext:flex ext:flex-col ext:gap-3" @submit.prevent="save">
        <oc-text-input
          id="task-title"
          v-model="title"
          :label="$gettext('Title')"
          :disabled="readOnly"
          :required-mark="true"
        />

        <oc-select
          v-if="!readOnly"
          v-model="list"
          :options="lists"
          option-label="name"
          :clearable="false"
          :searchable="false"
          :label="$gettext('List')"
        >
          <template #option="option">
            <span class="ext:inline-flex ext:items-center ext:gap-2">
              <span class="dot" :style="{ backgroundColor: option.color }" />{{ option.name }}
            </span>
          </template>
        </oc-select>

        <div class="ext:grid ext:grid-cols-1 ext:sm:grid-cols-2 ext:gap-3">
          <label class="field">
            <span>{{ $gettext('Due date') }}</span>
            <input v-model="dueDay" type="date" :disabled="readOnly" />
          </label>
          <label class="field">
            <span>{{ $gettext('Time (optional)') }}</span>
            <input v-model="dueTime" type="time" :disabled="readOnly || !dueDay" />
          </label>
        </div>

        <div class="ext:inline-flex ext:items-center ext:gap-2">
          <span class="ext:text-sm" aria-hidden="true">{{ $gettext('Priority') }}</span>
          <filter-tabs
            v-if="!readOnly"
            :model-value="priority ?? 'none'"
            :tabs="priorityOptions"
            :label="$gettext('Priority')"
            @update:model-value="priority = $event === 'none' ? null : $event"
          />
          <span v-else class="ext:text-sm">
            {{ priorityOptions.find((o) => o.value === (priority ?? 'none'))?.label }}
          </span>
        </div>

        <oc-textarea v-model="notes" :label="$gettext('Notes')" :disabled="readOnly" />

        <p
          v-if="todo?.recurring"
          class="ext:m-0 ext:inline-flex ext:items-center ext:gap-1.5 ext:text-xs ext:text-role-on-surface-variant"
        >
          <oc-icon name="repeat" size="xsmall" />
          {{ $gettext('Repeats, as set in a task app. Completing it here completes every occurrence.') }}
        </p>

        <div v-if="todo && !readOnly" class="ext:flex ext:justify-start">
          <oc-button appearance="raw" class="ext:text-role-error" :disabled="saving" @click="emit('delete')">
            <oc-icon name="delete-bin" size="small" />
            {{ $gettext('Delete task') }}
          </oc-button>
        </div>
        <button type="submit" hidden />
      </form>
    </template>
  </oc-modal>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useGettext } from 'vue3-gettext'
import { CalendarSource, TodoDraft, TodoItem } from '../composables/useCaldav'
import type { Priority } from '../todo'
import FilterTabs from './FilterTabs.vue'

type PriorityOption = Exclude<Priority, null> | 'none'

const props = defineProps<{
  /** Existing task, or null to create one */
  todo: TodoItem | null
  initial: TodoDraft
  /** Lists the task can be put in */
  lists: CalendarSource[]
  readOnly: boolean
  saving: boolean
}>()
const emit = defineEmits<{
  (e: 'save', draft: TodoDraft): void
  (e: 'delete'): void
  (e: 'close'): void
}>()

const { $gettext } = useGettext()

const title = ref(props.initial.title)
const notes = ref(props.initial.notes)
const priority = ref<Priority>(props.initial.priority)
const list = ref(props.lists.find((l) => l.href === props.initial.listHref) ?? props.lists[0])
const dueDay = ref(props.initial.due ? dayInput(props.initial.due) : '')
const dueTime = ref(props.initial.due && !props.initial.dueAllDay ? timeInput(props.initial.due) : '')

const priorityOptions = computed(() => [
  { value: 'none' as PriorityOption, label: $gettext('None') },
  { value: 'low' as PriorityOption, label: $gettext('Low') },
  { value: 'medium' as PriorityOption, label: $gettext('Medium') },
  { value: 'high' as PriorityOption, label: $gettext('High') }
])
const modalTitle = computed(() => {
  if (!props.todo) return $gettext('New task')
  return props.readOnly ? props.todo.title || $gettext('Task') : $gettext('Edit task')
})
const canSave = computed(() => !props.readOnly && !!title.value.trim() && !!list.value)

function save() {
  if (!canSave.value) return
  let due: Date | null = null
  if (dueDay.value) {
    const [y, m, d] = dueDay.value.split('-').map(Number)
    const [hh, mm] = dueTime.value ? dueTime.value.split(':').map(Number) : [0, 0]
    due = new Date(y, m - 1, d, hh, mm)
  }
  emit('save', {
    listHref: list.value!.href,
    title: title.value.trim(),
    notes: notes.value,
    due,
    dueAllDay: !dueTime.value,
    priority: priority.value
  })
}

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function dayInput(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function timeInput(date: Date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}
</script>

<style scoped>
.dot {
  display: inline-block;
  width: 0.65rem;
  height: 0.65rem;
  border-radius: 9999px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.875rem;
}
.field input {
  padding: 0.45rem 0.6rem;
  border: 1px solid var(--oc-role-outline);
  border-radius: 0.25rem;
  background: var(--oc-role-surface);
  color: var(--oc-role-on-surface);
  font: inherit;
  color-scheme: light dark;
}
.field input:focus {
  outline: 2px solid var(--oc-role-primary);
  outline-offset: -1px;
}
.field input:disabled {
  opacity: 0.6;
}
</style>

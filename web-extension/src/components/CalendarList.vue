<template>
  <nav class="ext:flex ext:flex-col ext:gap-3" :aria-label="texts.nav">
    <section v-for="group in groups" :key="group.title">
      <h2
        class="ext:text-xs ext:font-semibold ext:uppercase ext:tracking-wide ext:text-role-on-surface-variant ext:mt-0 ext:mb-2"
      >
        {{ group.title }}
      </h2>
      <p v-if="!group.items.length" class="ext:text-sm ext:text-role-on-surface-variant ext:m-0">
        {{ group.empty }}
      </p>
      <ul class="ext:list-none ext:m-0 ext:p-0 ext:flex ext:flex-col ext:gap-1">
        <li v-for="cal in group.items" :key="cal.href" class="with-action">
          <label
            class="calendar-row ext:flex ext:items-center ext:gap-2 ext:px-2 ext:py-1.5 ext:rounded ext:cursor-pointer"
          >
            <input
              type="checkbox"
              class="swatch"
              :style="{ '--swatch': cal.color }"
              :checked="!hidden.includes(cal.href)"
              @change="emit('toggle', cal.href)"
            />
            <span class="ext:flex-1 ext:min-w-0">
              <span class="ext:block ext:truncate ext:text-sm">{{ cal.name }}</span>
              <span
                v-if="owners[cal.href]"
                class="ext:block ext:truncate ext:text-xs ext:text-role-on-surface-variant"
              >
                {{ $gettext('by %{name}', { name: displayName(owners[cal.href]) }) }}
              </span>
            </span>
            <oc-icon
              v-if="!cal.writable"
              name="eye"
              size="xsmall"
              :title="$gettext('Read only')"
              class="ext:text-role-on-surface-variant"
            />
          </label>
          <oc-button
            v-if="owners[cal.href]"
            appearance="raw"
            size="small"
            class="row-action"
            :aria-label="texts.leave(cal.name)"
            :title="texts.leave(cal.name)"
            @click="emit('leave', cal)"
          >
            <oc-icon name="close" size="small" />
          </oc-button>
          <oc-button
            v-else
            appearance="raw"
            size="small"
            class="row-action"
            :aria-label="$gettext('Settings of %{name}', { name: cal.name })"
            :title="$gettext('Settings of %{name}', { name: cal.name })"
            @click="emit('edit', cal)"
          >
            <oc-icon name="settings-3" size="small" />
          </oc-button>
        </li>
      </ul>
    </section>

    <section v-if="peopleEnabled" class="people">
      <h2
        class="ext:text-xs ext:font-semibold ext:uppercase ext:tracking-wide ext:text-role-on-surface-variant ext:mt-0 ext:mb-2"
      >
        {{ $gettext('People') }}
      </h2>
      <p v-if="!people.length" class="ext:text-sm ext:text-role-on-surface-variant ext:mt-0 ext:mb-2">
        {{ $gettext('See when colleagues are busy. You only see their busy times, and the events they made public.') }}
      </p>
      <ul class="ext:list-none ext:m-0 ext:p-0 ext:flex ext:flex-col ext:gap-1">
        <li v-for="person in people" :key="person.id" class="with-action">
          <label
            class="calendar-row ext:flex ext:items-center ext:gap-2 ext:px-2 ext:py-1.5 ext:rounded ext:cursor-pointer"
          >
            <input
              type="checkbox"
              class="swatch round"
              :style="{ '--swatch': person.color }"
              :checked="!person.hidden"
              @change="emit('togglePerson', person.id)"
            />
            <span class="ext:flex-1 ext:min-w-0">
              <span class="ext:block ext:truncate ext:text-sm">{{ person.name }}</span>
              <span class="ext:block ext:truncate ext:text-xs ext:text-role-on-surface-variant">
                {{ $gettext('Availability') }}
              </span>
            </span>
          </label>
          <oc-button
            appearance="raw"
            size="small"
            class="row-action"
            :aria-label="$gettext('Stop showing %{name}', { name: person.name })"
            :title="$gettext('Stop showing %{name}', { name: person.name })"
            @click="emit('removePerson', person.id)"
          >
            <oc-icon name="close" size="small" />
          </oc-button>
        </li>
      </ul>
    </section>

    <oc-button appearance="outline" size="small" @click="emit('create')">
      <oc-icon name="add" size="small" />
      {{ texts.create }}
    </oc-button>
    <oc-button
      v-if="peopleEnabled"
      appearance="outline"
      size="small"
      :disabled="people.length >= maxPeople"
      :title="people.length >= maxPeople ? $gettext('You can show up to %{n} people', { n: String(maxPeople) }) : undefined"
      @click="emit('addPerson')"
    >
      <oc-icon name="user-add" size="small" />
      {{ $gettext('Add a person') }}
    </oc-button>
    <oc-button
      type="router-link"
      :to="{ name: 'calendar-sharing', query: sharingQuery }"
      appearance="outline"
      size="small"
    >
      <oc-icon name="share" size="small" />
      {{ $gettext('Manage sharing') }}
    </oc-button>

    <source-link class="ext:mt-2" />
  </nav>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useGettext } from 'vue3-gettext'
import { CalendarSource, Component } from '../composables/useCaldav'
import SourceLink from './SourceLink.vue'
import { useUserDirectory } from '../composables/useUserDirectory'
import type { WatchedPerson } from '../availability'

const props = withDefaults(
  defineProps<{
    calendars: CalendarSource[]
    hidden: string[]
    /** calendar href -> owner user id, for calendars shared with the current user */
    owners: Record<string, string>
    people?: WatchedPerson[]
    meId?: string
    /** The server offers free/busy */
    peopleEnabled?: boolean
    maxPeople?: number
    /** Calendars (VEVENT) or task lists (VTODO) */
    component?: Component
    /** Query of the "Manage sharing" link (where to go back to) */
    sharingQuery?: Record<string, string>
  }>(),
  { people: () => [], meId: '', peopleEnabled: false, maxPeople: 10, component: 'VEVENT', sharingQuery: () => ({}) }
)
const emit = defineEmits<{
  (e: 'toggle', href: string): void
  (e: 'create'): void
  (e: 'addPerson'): void
  (e: 'removePerson' | 'togglePerson', id: string): void
  (e: 'edit' | 'leave', calendar: CalendarSource): void
}>()

const { $gettext } = useGettext()
const { displayName } = useUserDirectory()

const texts = computed(() =>
  props.component === 'VTODO'
    ? {
        nav: $gettext('Task lists'),
        mine: $gettext('My task lists'),
        none: $gettext('No task list yet.'),
        create: $gettext('New task list'),
        leave: (name: string) => $gettext('Remove %{name} from my task lists', { name })
      }
    : {
        nav: $gettext('Calendars'),
        mine: $gettext('My calendars'),
        none: $gettext('No calendar yet.'),
        create: $gettext('New calendar'),
        leave: (name: string) => $gettext('Remove %{name} from my calendars', { name })
      }
)

const groups = computed(() => [
  {
    title: texts.value.mine,
    empty: texts.value.none,
    items: props.calendars.filter((c) => !props.owners[c.href])
  },
  {
    title: $gettext('Shared with me'),
    empty: $gettext('Nothing shared with you yet.'),
    items: props.calendars.filter((c) => props.owners[c.href])
  }
])
</script>

<style scoped>
.calendar-row:hover {
  background-color: var(--oc-role-surface-container-high);
}
.swatch {
  appearance: none;
  flex-shrink: 0;
  width: 1rem;
  height: 1rem;
  margin: 0;
  border-radius: 0.25rem;
  border: 2px solid var(--swatch);
  cursor: pointer;
}
.swatch.round {
  border-radius: 9999px;
}
.swatch:checked {
  background: var(--swatch)
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-7' fill='none' stroke='white' stroke-width='2'/%3E%3C/svg%3E")
    center / 0.8rem no-repeat;
}
.with-action {
  position: relative;
}
.with-action .calendar-row {
  padding-right: 2rem;
}
.row-action {
  position: absolute;
  top: 50%;
  right: 0.25rem;
  transform: translateY(-50%);
  opacity: 0;
  color: var(--oc-role-on-surface-variant);
}
.with-action:hover .row-action,
.row-action:focus-visible {
  opacity: 1;
}
/* touch screens have no hover: keep the button visible */
@media (hover: none) {
  .row-action {
    opacity: 1;
  }
}
.swatch:focus-visible {
  outline: 2px solid var(--oc-role-primary);
  outline-offset: 2px;
}
</style>

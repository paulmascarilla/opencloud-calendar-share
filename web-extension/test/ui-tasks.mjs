// Task lists in a real (headless) browser: add, reorder, edit, a shared list where the recipient completes a task,
// the owner sees it, clears completed tasks; the default task list cannot be deleted.
// Needs alice and bob (Test-<user>-12345); creates its own task list through the API.
// usage: [BROWSER=firefox] OC=https://localhost:9200 node test/ui-tasks.mjs <screenshot dir>
import { launch } from './browser.mjs'
const [out] = process.argv.slice(2)
const OC = process.env.OC ?? 'https://localhost:9200'
const pass = (user) => `Test-${user}-12345`
const auth = (user) => ({ Authorization: 'Basic ' + Buffer.from(`${user}:${pass(user)}`).toString('base64') })
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'

async function api(user, method, path, body, headers = {}) {
  const r = await fetch(OC + path, {
    method,
    headers: { ...auth(user), ...(body && !body.startsWith('<') ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body
  })
  return { status: r.status, text: await r.text() }
}
const me = async (user) => JSON.parse((await api(user, 'GET', '/graph/v1.0/me')).text).id
const LIST = 'ui-groceries'
const listHref = async (user) => `/caldav/${await me(user)}/${LIST}/`
/** Titles of the list's tasks, with [x] for the completed ones, as stored. */
async function stored(user) {
  const r = await api(user, 'REPORT', await listHref(user),
    '<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><C:calendar-data/></D:prop><C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VTODO"/></C:comp-filter></C:filter></C:calendar-query>',
    { Depth: '1', 'Content-Type': 'application/xml' })
  return [...r.text.matchAll(/BEGIN:VTODO([\s\S]*?)END:VTODO/g)]
    .map(([, body]) => `${/STATUS:COMPLETED/.test(body) ? '[x] ' : ''}${/SUMMARY:(.*)/.exec(body)?.[1].trim()}`)
    .sort()
}

let failures = 0
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'KO  '} ${name}`); if (!ok) failures++ }

for (const user of ['alice', 'bob']) await api(user, 'PROPFIND', '/caldav/')
const href = await listHref('alice')
await api('alice', 'DELETE', href)
await api('alice', 'MKCALENDAR', href, `<?xml version="1.0"?><C:mkcalendar xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:I="http://apple.com/ns/ical/"><D:set><D:prop><D:displayname>Groceries</D:displayname><I:calendar-color>#2e8b57</I:calendar-color><C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set></D:prop></D:set></C:mkcalendar>`)
await api('alice', 'PUT', `/calshare/v1/calendars/${LIST}/shares/bob`, '{"permission":"write"}')

const browser = await launch()
async function open(user) {
  const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1400, height: 860 }, locale: 'en-US' })
  page.on('pageerror', (e) => console.log(`[pageerror ${user}] ${e.message}`))
  page.on('response', (r) => { if (r.status() >= 400 && /\/(caldav|calshare)\//.test(r.url())) console.log(`[http ${r.status()}] ${r.request().method()} ${r.url()}`) })
  await page.goto(`${OC}/calendar/tasks`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('input[type=password], aside', { timeout: 30000 })
  if (await page.locator('input[type=password]').count()) {
    await page.locator('input:not([type=password]):not([type=hidden])').first().fill(user)
    await page.locator('input[type=password]').fill(pass(user))
    await page.keyboard.press('Enter')
  }
  await page.waitForSelector('aside nav', { timeout: 30000 })
  await page.waitForTimeout(2000)
  return page
}
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png` })
const card = (page, name) => page.locator('section', { has: page.locator('h2', { hasText: name }) })

// alice adds two tasks to Groceries with New task
const alice = await open('alice')
check('sidebar lists the task lists', (await alice.locator('aside nav').innerText()).includes('Groceries'))
for (const title of ['Milk', 'Bread']) {
  await alice.getByRole('button', { name: 'New task', exact: true }).click()
  await alice.locator('#task-title').fill(title)
  await alice.locator('.oc-modal .oc-select').click()
  await alice.getByRole('option', { name: 'Groceries' }).click()
  await alice.locator('.oc-modal').getByRole('button', { name: 'Save' }).click()
  await alice.waitForTimeout(1000)
}
await shot(alice, 'tasks-1-added')
check('New task stores the tasks', JSON.stringify(await stored('alice')) === JSON.stringify(['Bread', 'Milk']))
check('both show in the Groceries card', /Milk[\s\S]*Bread|Bread[\s\S]*Milk/.test(await card(alice, 'Groceries').innerText()))

// several lists load at once: the last one to answer (here Errands, held back) must not empty the others
const errands = `/caldav/${await me('alice')}/ui-errands/`
await api('alice', 'DELETE', errands)
await api('alice', 'MKCALENDAR', errands, `<?xml version="1.0"?><C:mkcalendar xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:set><D:prop><D:displayname>Errands</D:displayname><C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set></D:prop></D:set></C:mkcalendar>`)
await api('alice', 'PUT', `${errands}ui-stamps.ics`,
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ui-tasks//EN', 'BEGIN:VTODO', 'UID:ui-stamps', 'DTSTAMP:20260101T000000Z', 'SUMMARY:Stamps', 'END:VTODO', 'END:VCALENDAR', ''].join('\r\n'),
  { 'Content-Type': 'text/calendar' })
const holdBack = async (route) => {
  if (route.request().method() === 'REPORT') await new Promise((resolve) => setTimeout(resolve, 1500))
  await route.continue()
}
await alice.route('**/ui-errands/', holdBack)
await alice.reload({ waitUntil: 'domcontentloaded' })
await card(alice, 'Errands').getByText('Stamps').waitFor({ timeout: 30000 }).catch(() => {})
check('the slowest list shows its tasks', (await card(alice, 'Errands').innerText()).includes('Stamps'))
check('the other lists keep theirs', /Milk[\s\S]*Bread|Bread[\s\S]*Milk/.test(await card(alice, 'Groceries').innerText()))
await alice.unroute('**/ui-errands/', holdBack)
await api('alice', 'DELETE', errands)

// alice puts Bread first in her own order, with the keyboard
await alice.getByRole('radio', { name: 'My order' }).click()
await alice.getByRole('button', { name: 'Move Bread' }).focus()
await alice.keyboard.press('ArrowUp')
await alice.waitForTimeout(1500)
check('Bread moved before Milk', /Bread[\s\S]*Milk/.test(await card(alice, 'Groceries').innerText()))
const sorted = await api('alice', 'REPORT', href,
  '<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><C:calendar-data/></D:prop><C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VTODO"/></C:comp-filter></C:filter></C:calendar-query>',
  { Depth: '1', 'Content-Type': 'application/xml' })
check('the order is stored as X-APPLE-SORT-ORDER', sorted.text.includes('X-APPLE-SORT-ORDER'))

// alice gives Bread a due date and a high priority
await card(alice, 'Groceries').getByRole('button', { name: 'Bread', exact: true }).click()
await alice.waitForSelector('#task-title')
await alice.locator('input[type=date]').fill('2026-10-22')
await alice.getByRole('radio', { name: 'High' }).click()
await alice.getByRole('button', { name: 'Save' }).click()
await alice.waitForTimeout(1500)
await shot(alice, 'tasks-2-edited')
check('the row shows the priority', (await card(alice, 'Groceries').innerText()).includes('High'))

// bob sees the shared list and completes Milk
const bob = await open('bob')
await shot(bob, 'tasks-3-bob')
check('bob sees the shared list', (await bob.locator('aside nav').innerText()).includes('Groceries (Alice)'))
await card(bob, 'Groceries (Alice)').getByRole('checkbox', { name: 'Mark Milk as done' }).click()
await bob.waitForTimeout(1500)
check('bob completed Milk', JSON.stringify(await stored('alice')) === JSON.stringify(['Bread', '[x] Milk']))
check('Milk leaves the open tasks', !(await card(bob, 'Groceries (Alice)').innerText()).includes('Milk'))

// alice sees it after the next refresh, then clears completed tasks
await alice.reload({ waitUntil: 'domcontentloaded' })
await alice.waitForSelector('aside nav'); await alice.waitForTimeout(2000)
check('alice no longer sees Milk as open', !(await card(alice, 'Groceries').innerText()).includes('Milk'))
await alice.getByRole('radio', { name: 'Completed' }).click()
check('Milk is in the completed tasks', (await card(alice, 'Groceries').innerText()).includes('Milk'))
await card(alice, 'Groceries').getByRole('button', { name: 'Clear completed' }).click()
await alice.waitForTimeout(500)
await shot(alice, 'tasks-4-clear')
check('confirmation counts the tasks', (await alice.locator('.oc-modal').innerText()).includes('1 completed task'))
await alice.locator('.oc-modal').getByRole('button', { name: 'Delete' }).click()
await alice.waitForTimeout(1500)
check('completed tasks are deleted', JSON.stringify(await stored('alice')) === JSON.stringify(['Bread']))

// alice deletes Bread with the trash icon of its row
await alice.getByRole('radio', { name: 'All' }).click()
await card(alice, 'Groceries').getByRole('button', { name: 'Delete Bread' }).click()
await alice.waitForTimeout(1500)
check('the trash icon deletes the task', JSON.stringify(await stored('alice')) === JSON.stringify([]))

// the default task list cannot be deleted
await alice.getByRole('button', { name: 'Settings of Tasks', exact: true }).click()
await alice.waitForSelector('#calendar-settings-name')
check('delete disabled for the default task list', await alice.getByRole('button', { name: 'Delete task list' }).isDisabled())
await alice.getByRole('button', { name: 'Cancel' }).click()

await api('alice', 'DELETE', `/calshare/v1/calendars/${LIST}`)
await browser.close()
console.log(failures ? `${failures} check(s) failed` : 'all checks passed')
process.exit(failures ? 1 : 0)

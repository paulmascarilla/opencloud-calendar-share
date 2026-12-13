// Unit tests of the CalDAV writes (in-memory server): pnpm test:unit
import assert from 'node:assert/strict'
import { ConflictError, Dav, HttpError, rewriteObject } from '../src/dav'

const FROM = '/caldav/u/shared/x.ics'
const LIST = '/caldav/u/mine/'
const TO = `${LIST}x.ics`

/** A server holding FROM. ``onDelete`` runs before each DELETE of FROM, and may throw or change the store. */
function server(onDelete: (attempt: number, store: Map<string, string>) => void = () => {}) {
  const store = new Map([[FROM, 'v1']])
  const etag = (href: string) => `"${store.get(href)}"`
  let deletes = 0
  const dav: Dav = async (method, href, body, headers = {}) => {
    if (method === 'DELETE' && href === FROM) onDelete(++deletes, store)
    if (method === 'PUT') {
      if (headers['If-None-Match'] && store.has(href)) throw new ConflictError('exists')
      if (headers['If-Match'] && headers['If-Match'] !== etag(href)) throw new ConflictError('changed')
      store.set(href, body!)
      return { data: '', headers: { etag: etag(href) } }
    }
    if (!store.has(href)) throw new HttpError('not found', 404)
    if (method === 'DELETE') {
      if (headers['If-Match'] && headers['If-Match'] !== etag(href)) throw new ConflictError('changed')
      store.delete(href)
      return { data: '', headers: {} }
    }
    return { data: store.get(href)!, headers: { etag: etag(href) } }
  }
  return { dav, store, deletes: () => deletes }
}
const edit = (ics: string) => `${ics}+edit`
const content = (store: Map<string, string>) => Object.fromEntries(store)

// 1. rewriting in place, also when the collection is the one it is in
for (const collection of [undefined, '/caldav/u/shared/']) {
  const { dav, store } = server()
  assert.equal(await rewriteObject(dav, FROM, edit, collection), FROM)
  assert.deepEqual(content(store), { [FROM]: 'v1+edit' })
}
console.log('ok rewrite in place')

// 2. a conflict found by the change writes nothing, not even the copy of a move
{
  const { dav, store } = server()
  const conflict = () => { throw new ConflictError('title') }
  await assert.rejects(rewriteObject(dav, FROM, conflict, LIST), ConflictError)
  assert.deepEqual(content(store), { [FROM]: 'v1' })
}
console.log('ok conflict writes nothing')

// 3. a move leaves the object in the other collection only
{
  const { dav, store } = server()
  assert.equal(await rewriteObject(dav, FROM, edit, LIST), TO)
  assert.deepEqual(content(store), { [TO]: 'v1+edit' })
}
console.log('ok move')

// 4. the original was changed meanwhile (412), or the share became read-only (403): no duplicate is left
{
  const { dav, store } = server((_, s) => s.set(FROM, 'v2'))
  await assert.rejects(rewriteObject(dav, FROM, edit, LIST), ConflictError)
  assert.deepEqual(content(store), { [FROM]: 'v2' })
}
{
  const { dav, store, deletes } = server(() => { throw new HttpError('forbidden', 403) })
  await assert.rejects(rewriteObject(dav, FROM, edit, LIST), (e: HttpError) => e.status === 403)
  assert.deepEqual(content(store), { [FROM]: 'v1' })
  assert.equal(deletes(), 1)
}
console.log('ok refused move leaves no duplicate')

// 5. the answer to the DELETE is lost: the task is never lost, whether the server had deleted the original or not
for (const deleted of [true, false]) {
  const { dav, store } = server((attempt, s) => {
    if (attempt > 1) return
    if (deleted) s.delete(FROM)
    throw new Error('Network Error')
  })
  assert.equal(await rewriteObject(dav, FROM, edit, LIST), TO)
  assert.deepEqual(content(store), { [TO]: 'v1+edit' })
}
{
  const { dav, store } = server(() => { throw new HttpError('bad gateway', 502) })
  await assert.rejects(rewriteObject(dav, FROM, edit, LIST), (e: HttpError) => e.status === 502)
  assert.equal(store.get(TO), 'v1+edit')
}
console.log('ok all CalDAV write tests passed')

import { useEffect, useState } from 'react'

export type Item = { id: number; file: File }
function db<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((ok, no) => {
    const open = indexedDB.open('pdfmaster', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('files', { keyPath: 'id', autoIncrement: true })
    open.onerror = () => no(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('files', mode)
      const req = act(tx.objectStore('files'))
      tx.oncomplete = () => { open.result.close(); ok(req.result) }
      tx.onabort = () => { open.result.close(); no(tx.error) }
    }
  })
}
const list = () => db<Item[]>('readonly', s => s.getAll())
// keeps the newest 20; replaces an older entry with the same name and size
export async function remember(file: File) {
  try {
    const all = await list()
    const old = all.filter(i => i.file.name === file.name && i.file.size === file.size)
    const rest = all.filter(i => !old.includes(i))
    for (const i of [...old, ...rest.slice(0, Math.max(0, rest.length - 19))]) await db('readwrite', s => s.delete(i.id))
    await db('readwrite', s => s.add({ file }))
  } catch { /* storage full or blocked: the tool result can still be saved to the phone */ }
}
export function save(f: File) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(f); a.download = f.name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
export function Recent({ read }: { read: (f: File) => void }) {
  const [items, setItems] = useState<Item[]>([])
  const load = () => list().then(x => setItems(x.reverse()), () => {})
  useEffect(() => { load() }, [])
  return <section>
    <h2>Recent files</h2>
    {!items.length && <p>Files you open or create will appear here.</p>}
    <ul>{items.map(({ id, file }) => <li key={id} className="recent">
      <span>{file.name} ({Math.ceil(file.size / 1024)} KB)</span>
      {file.type === 'application/pdf' && <button onClick={() => read(file)}>Open</button>}
      <button onClick={() => save(file)}>Save</button>
      {navigator.canShare?.({ files: [file] }) && <button onClick={() => navigator.share({ files: [file] }).catch(() => {})}>Share</button>}
      <button aria-label={`Remove ${file.name} from recent files`} onClick={() => db('readwrite', s => s.delete(id)).then(load)}>✕</button>
    </li>)}</ul>
    {items.length > 0 && <p>These are copies kept inside the app. Removing one does not delete the file on your phone. Clearing Chrome's site data erases them.</p>}
  </section>
}

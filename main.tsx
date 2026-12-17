import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PDFDocument } from 'pdf-lib'
import { registerSW } from 'virtual:pwa-register'
import './style.css'

async function toPng(file: File) {
  const bmp = await createImageBitmap(file)
  const c = document.createElement('canvas')
  c.width = bmp.width; c.height = bmp.height
  c.getContext('2d')!.drawImage(bmp, 0, 0); bmp.close()
  const blob = await new Promise<Blob>((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Image is too large')), 'image/png'))
  return blob.arrayBuffer()
}

async function build(mode: Mode, files: File[], onStep: (n: number) => void) {
  const out = await PDFDocument.create()
  for (const [i, f] of files.entries()) {
    onStep(i + 1)
    if (mode === 'merge') {
      const src = await PDFDocument.load(await f.arrayBuffer())
      ;(await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p))
    } else {
      const img = f.type === 'image/jpeg' ? await out.embedJpg(await f.arrayBuffer()) : await out.embedPng(await toPng(f))
      const page = out.addPage([595.28, 841.89]) // A4
      const s = img.scaleToFit(547, 794)
      page.drawImage(img, { x: (595.28 - s.width) / 2, y: (841.89 - s.height) / 2, ...s })
    }
  }
  return new Blob([await out.save() as BlobPart], { type: 'application/pdf' })
}

type Mode = 'merge' | 'images'
const tools = {
  merge: { title: 'Merge PDFs', hint: 'Join several PDFs into one', accept: 'application/pdf', min: 2 },
  images: { title: 'Image to PDF', hint: 'Turn photos into A4 pages', accept: 'image/jpeg,image/png,image/webp,image/bmp', min: 1 }
}

function Tool({ mode, back }: { mode: Mode; back: () => void }) {
  const t = tools[mode]
  const [files, setFiles] = useState<File[]>([])
  const [name, setName] = useState('document')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<File>()
  const change = (next: File[]) => { setFiles(next); setResult(undefined); setMsg('') }
  const up = (i: number) => { const n = [...files];[n[i - 1], n[i]] = [n[i], n[i - 1]]; change(n) }
  async function run() {
    setBusy(true)
    try {
      const blob = await build(mode, files, n => setMsg(`Processing ${n} of ${files.length}`))
      setResult(new File([blob], `${name.trim() || 'document'}.pdf`, { type: blob.type }))
      setMsg('Your PDF is ready.')
    } catch (e) {
      setMsg(`Could not create the PDF. Remove any locked or damaged file and try again. (${(e as Error).message})`)
    }
    setBusy(false)
  }
  function save() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(result!); a.download = result!.name; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  }
  return <main>
    <button onClick={back} disabled={busy}>Back</button>
    <h2>{t.title}</h2>
    <label className="pick">Choose files
      <input type="file" multiple hidden accept={t.accept} disabled={busy}
        onChange={e => { change([...files, ...Array.from(e.target.files ?? [])]); e.target.value = '' }} />
    </label>
    <ol>{files.map((f, i) => <li key={i}>
      <span>{f.name}</span>
      <button aria-label="Move up" disabled={busy || !i} onClick={() => up(i)}>↑</button>
      <button aria-label="Remove" disabled={busy} onClick={() => change(files.filter((_, j) => j !== i))}>✕</button>
    </li>)}</ol>
    <label>File name<input value={name} disabled={busy} onChange={e => { setName(e.target.value); setResult(undefined) }} /></label>
    <button className="main" disabled={busy || files.length < t.min} onClick={run}>Create PDF</button>
    <p role="status">{msg}</p>
    {result && <>
      <button className="main" onClick={save}>Save to phone</button>
      {navigator.canShare?.({ files: [result] }) &&
        <button onClick={() => navigator.share({ files: [result] }).catch(() => {})}>Share</button>}
    </>}
  </main>
}

function App() {
  const [mode, setMode] = useState<Mode>()
  return <>
    <header><h1>PDF MASTER</h1><p>Your files stay on your device.</p></header>
    {mode ? <Tool key={mode} mode={mode} back={() => setMode(undefined)} /> : <main>
      {(Object.keys(tools) as Mode[]).map(m =>
        <button key={m} className={`card ${m}`} onClick={() => setMode(m)}><b>{tools[m].title}</b><span>{tools[m].hint}</span></button>)}
    </main>}
  </>
}
createRoot(document.getElementById('root')!).render(<App />)
const update = registerSW({ onNeedRefresh() { if (confirm('A new version is ready. Update now?')) update(true) } })

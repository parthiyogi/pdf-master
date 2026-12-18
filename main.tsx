import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PDFDocument } from 'pdf-lib'
import { registerSW } from 'virtual:pwa-register'
import { BookOpen, FileArchive, PenLine, Combine, Scissors, FileImage, Images, FileText, FileOutput, Minimize2, Scaling, RefreshCw, FolderOpen, type LucideIcon } from 'lucide-react'
import { ExtraTool, type Extra } from './tools'
import { Recent, remember } from './recent'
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
      const made = new File([blob], `${name.trim() || 'document'}.pdf`, { type: blob.type })
      await remember(made); setResult(made)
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

type Card = [string, LucideIcon, string, (Mode | Extra)?]
const groups: [string, string, Card[]][] = [
  ['PDF tools', '#20BFE5', [['PDF Reader', BookOpen, 'Read and zoom', 'reader'], ['PDF Editor', PenLine, 'Annotate and sign', 'edit'], ['PDF Merger', Combine, 'Join PDFs', 'merge'], ['PDF Splitter', Scissors, 'Separate pages', 'split'], ['PDF Size Reducer', FileArchive, 'Make PDFs smaller', 'shrink']]],
  ['Convert', '#FF9B42', [['Image to PDF', FileImage, 'Photos to A4', 'images'], ['PDF to Images', Images, 'JPG, PNG, WEBP', 'toimg'], ['PDF to Word', FileText, 'Editable DOCX'], ['Word to PDF', FileOutput, 'DOCX to PDF']]],
  ['Images and files', '#EC5A9B', [['Image Compressor', Minimize2, 'Smaller files', 'image'], ['Image Resizer', Scaling, 'Change width', 'image'], ['Image Converter', RefreshCw, 'Change format', 'image'], ['File Manager', FolderOpen, 'Your documents']]]
]

function App() {
  const [open, setOpen] = useState<{ id: Mode | Extra; title: string; file?: File }>()
  const back = () => setOpen(undefined)
  return <>
    <header><img src="./icon-192.png" alt="" width="56" height="56" /><div><h1>PDF MASTER</h1><p>Your files stay on your device.</p></div></header>
    {!open ? <main>{groups.map(([group, color, cards]) => <section key={group}>
      <h2>{group}</h2>
      <div className="grid">{cards.map(([title, Icon, hint, id]) =>
        <button key={title} className="card" disabled={!id} onClick={() => setOpen({ id: id!, title })}>
          <i style={{ background: color }}><Icon size={30} aria-hidden /></i><b>{title}</b><span>{id ? hint : 'Not built yet'}</span>
        </button>)}</div>
    </section>)}<Recent read={file => setOpen({ id: 'reader', title: 'PDF Reader', file })} /></main>
      : open.id === 'merge' || open.id === 'images' ? <Tool mode={open.id} back={back} />
        : <ExtraTool kind={open.id} title={open.title} back={back} initial={open.file} />}
  </>
}
createRoot(document.getElementById('root')!).render(<App />)
const update = registerSW({ onNeedRefresh() { if (confirm('A new version is ready. Update now?')) update(true) } })

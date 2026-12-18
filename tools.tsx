import { useEffect, useRef, useState } from 'react'
import { PDFDocument } from 'pdf-lib'
import JSZip from 'jszip'
import * as pdfjs from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { Editor } from './editor'
import { remember, save } from './recent'
pdfjs.GlobalWorkerOptions.workerSrc = worker

export type Extra = 'reader' | 'split' | 'toimg' | 'image' | 'shrink' | 'edit'

const canvasBlob = (c: HTMLCanvasElement, type: string, q: number) =>
  new Promise<Blob>((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('File is too large')), type, q))
const open = async (f: File) => pdfjs.getDocument({ data: await f.arrayBuffer() }).promise
async function draw(doc: pdfjs.PDFDocumentProxy, n: number, scale: number, c: HTMLCanvasElement) {
  const page = await doc.getPage(n)
  const viewport = page.getViewport({ scale })
  c.width = viewport.width; c.height = viewport.height
  await page.render({ canvasContext: c.getContext('2d')!, viewport }).promise
}

function Reader({ file }: { file: File }) {
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy>()
  const [n, setN] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [err, setErr] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { open(file).then(setDoc, e => setErr(`Could not open this PDF. ${e.message}`)) }, [file])
  useEffect(() => {
    if (!doc) return
    const c = document.createElement('canvas')
    let live = true
    draw(doc, n, 2 * zoom, c).then(() => { if (live) { c.style.width = `${zoom * 100}%`; box.current?.replaceChildren(c) } }, e => setErr(e.message))
    return () => { live = false }
  }, [doc, n, zoom])
  if (!doc) return <p role="status">{err || 'Opening…'}</p>
  return <>
    <div className="bar">
      <button disabled={n <= 1} onClick={() => setN(n - 1)}>Previous</button>
      <span>{n} / {doc.numPages}</span>
      <button disabled={n >= doc.numPages} onClick={() => setN(n + 1)}>Next</button>
      <button aria-label="Zoom out" disabled={zoom <= .5} onClick={() => setZoom(zoom - .25)}>−</button>
      <button aria-label="Zoom in" disabled={zoom >= 2.5} onClick={() => setZoom(zoom + .25)}>+</button>
    </div>
    <div className="page" ref={box} /><p role="status">{err}</p>
  </>
}

// "1-3, 5" becomes [[0,1,2],[4]]; blank means one file per page
function ranges(text: string, total: number) {
  if (!text.trim()) return Array.from({ length: total }, (_, i) => [i])
  return text.split(',').map(part => {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
    const a = Number(m?.[1]), b = Number(m?.[2] ?? m?.[1])
    if (!m || a < 1 || b < a || b > total) throw new Error(`"${part.trim()}" is not a page range between 1 and ${total}`)
    return Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i)
  })
}

function Edit({ file }: { file: File }) {
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy>()
  const [err, setErr] = useState('')
  useEffect(() => { open(file).then(setDoc, e => setErr(`Could not open this PDF. ${e.message}`)) }, [file])
  return doc ? <Editor file={file} doc={doc} /> : <p role="status">{err || 'Opening…'}</p>
}

function Convert({ kind, file }: { kind: Exclude<Extra, 'reader' | 'edit'>; file: File }) {
  const [pages, setPages] = useState('')
  const [type, setType] = useState('image/jpeg')
  const [quality, setQuality] = useState(.8)
  const [width, setWidth] = useState('')
  const [level, setLevel] = useState('1.5,0.65')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<File>()
  useEffect(() => { setOut(undefined); setMsg('') }, [pages, type, quality, width, level])
  const base = file.name.replace(/\.[^.]+$/, '')
  const ext = type.split('/')[1].replace('jpeg', 'jpg')
  async function make() {
    if (kind === 'image') {
      const bmp = await createImageBitmap(file)
      const c = document.createElement('canvas')
      c.width = Math.min(Number(width) || bmp.width, 8000)
      c.height = Math.round(bmp.height * c.width / bmp.width)
      const g = c.getContext('2d')!
      if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height) }
      g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close()
      const blob = await canvasBlob(c, type, quality)
      return new File([blob], `${base}.${ext}`, { type })
    }
    if (kind === 'shrink') {
      const doc = await open(file)
      const small = await PDFDocument.create()
      const c = document.createElement('canvas')
      const [scale, q] = level.split(',').map(Number)
      for (let n = 1; n <= doc.numPages; n++) {
        setMsg(`Reducing page ${n} of ${doc.numPages}`)
        const { width: w, height: h } = (await doc.getPage(n)).getViewport({ scale: 1 })
        await draw(doc, n, scale, c)
        const img = await small.embedJpg(await (await canvasBlob(c, 'image/jpeg', q)).arrayBuffer())
        small.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h })
      }
      await doc.destroy()
      const bytes = await small.save()
      if (bytes.length >= file.size) throw new Error('This setting does not make the file smaller. Try Smallest, or keep the original.')
      return new File([bytes as BlobPart], `${base}-small.pdf`, { type: 'application/pdf' })
    }
    const zip = new JSZip()
    if (kind === 'split') {
      const src = await PDFDocument.load(await file.arrayBuffer())
      for (const [i, group] of ranges(pages, src.getPageCount()).entries()) {
        const part = await PDFDocument.create()
        ;(await part.copyPages(src, group)).forEach(p => part.addPage(p))
        zip.file(`${base}-part${i + 1}.pdf`, await part.save())
      }
    } else {
      const doc = await open(file)
      const c = document.createElement('canvas')
      for (const i of ranges(pages, doc.numPages).flat()) {
        setMsg(`Converting page ${i + 1}`)
        await draw(doc, i + 1, 2, c)
        zip.file(`${base}-page${i + 1}.${ext}`, await canvasBlob(c, type, quality))
      }
      await doc.destroy()
    }
    return new File([await zip.generateAsync({ type: 'blob' })], `${base}.zip`, { type: 'application/zip' })
  }
  async function run() {
    setBusy(true); setMsg('Working…'); setOut(undefined)
    try {
      const f = await make()
      await remember(f); setOut(f); setMsg(`Ready: ${f.name}, ${Math.ceil(f.size / 1024)} KB (original ${Math.ceil(file.size / 1024)} KB)`)
    } catch (e) { setMsg(`Could not finish. ${(e as Error).message}`) }
    setBusy(false)
  }
  return <>
    {kind === 'shrink' && <><p>Pages become pictures, so text can no longer be selected or searched. Your original is not changed.</p>
      <label>Size<select value={level} disabled={busy} onChange={e => setLevel(e.target.value)}>
        <option value="1,0.5">Smallest</option><option value="1.5,0.65">Balanced</option><option value="2,0.8">Clearest</option>
      </select></label></>}
    {(kind === 'split' || kind === 'toimg') && <label>Pages, for example 1-3, 5 (blank = all)<input value={pages} disabled={busy} onChange={e => setPages(e.target.value)} /></label>}
    {(kind === 'toimg' || kind === 'image') && <>
      <label>Format<select value={type} disabled={busy} onChange={e => setType(e.target.value)}>
        <option value="image/jpeg">JPG</option><option value="image/png">PNG</option><option value="image/webp">WEBP</option>
      </select></label>
      {type !== 'image/png' && <label>Quality {Math.round(quality * 100)}%<input type="range" min=".3" max="1" step=".05" value={quality} disabled={busy} onChange={e => setQuality(+e.target.value)} /></label>}
    </>}
    {kind === 'image' && <label>Width in pixels (blank = keep size)<input inputMode="numeric" value={width} disabled={busy} onChange={e => setWidth(e.target.value)} /></label>}
    <button className="main" disabled={busy} onClick={run}>{kind === 'split' ? 'Split PDF' : kind === 'shrink' ? 'Reduce size' : 'Convert'}</button>
    <p role="status">{msg}</p>
    {out && <button className="main" onClick={() => save(out)}>Save to phone</button>}
  </>
}

export function ExtraTool({ kind, title, back, initial }: { kind: Extra; title: string; back: () => void; initial?: File }) {
  const [file, setFile] = useState<File | undefined>(initial)
  const [id, setId] = useState(0)
  return <main>
    <button onClick={back}>Back</button>
    <h2>{title}</h2>
    <label className="pick">{file ? file.name : 'Choose a file'}
      <input type="file" hidden accept={kind === 'image' ? 'image/*' : 'application/pdf'}
        onChange={e => { const f = e.target.files?.[0]; if (f) { if (kind === 'reader' || kind === 'edit') remember(f); setFile(f); setId(id + 1) } e.target.value = '' }} />
    </label>
    {file && (kind === 'reader' ? <Reader key={id} file={file} /> : kind === 'edit' ? <Edit key={id} file={file} /> : <Convert key={id} kind={kind} file={file} />)}
  </main>
}

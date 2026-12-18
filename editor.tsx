import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { PDFDocument, rgb, degrees, LineCapStyle } from 'pdf-lib'
import type * as pdfjs from 'pdfjs-dist'
import { remember, save } from './recent'

type Pt = number[]
type Op = { p: number } & ({ k: 'text'; a: Pt; text: string; rot: number } | { k: 'box'; a: Pt; b: Pt } | { k: 'pen'; pts: Pt[] } | { k: 'rotate' } | { k: 'delete' })

export function Editor({ file, doc }: { file: File; doc: pdfjs.PDFDocumentProxy }) {
  const [ops, setOps] = useState<Op[]>([])
  const [redo, setRedo] = useState<Op[]>([])
  const [n, setN] = useState(0)
  const [tool, setTool] = useState<'view' | 'text' | 'box' | 'pen'>('view')
  const [text, setText] = useState('')
  const [view, setView] = useState<pdfjs.PageViewport>()
  const [live, setLive] = useState<Op>()
  const [msg, setMsg] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const kept = Array.from({ length: doc.numPages }, (_, i) => i).filter(i => !ops.some(o => o.k === 'delete' && o.p === i))
  const p = kept[Math.min(n, kept.length - 1)]
  const turns = ops.filter(o => o.k === 'rotate' && o.p === p).length
  useEffect(() => {
    let task: pdfjs.RenderTask | undefined, stop = false
    setView(undefined)
    doc.getPage(p + 1).then(page => {
      if (stop) return
      const v = page.getViewport({ scale: 1.5, rotation: (page.rotate + 90 * turns) % 360 })
      const c = canvas.current!
      c.width = v.width; c.height = v.height
      task = page.render({ canvasContext: c.getContext('2d')!, viewport: v })
      task.promise.then(() => { if (!stop) setView(v) }, () => {})
    })
    return () => { stop = true; task?.cancel() }
  }, [doc, p, turns])
  const add = (o: Op) => { setOps([...ops, o]); setRedo([]); setMsg('') }
  function point(e: PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return view!.convertToPdfPoint((e.clientX - r.left) * view!.width / r.width, (e.clientY - r.top) * view!.height / r.height)
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (tool === 'view') return
    const a = point(e)
    if (tool === 'text') return text.trim() ? add({ k: 'text', p, a, text, rot: view!.rotation }) : setMsg('Type your text first, then tap the page.')
    e.currentTarget.setPointerCapture(e.pointerId)
    setLive(tool === 'pen' ? { k: 'pen', p, pts: [a] } : { k: 'box', p, a, b: a })
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (live?.k === 'pen') setLive({ ...live, pts: [...live.pts, point(e)] })
    if (live?.k === 'box') setLive({ ...live, b: point(e) })
  }
  const end = () => { if (live) add(live); setLive(undefined) }
  const at = (q: Pt) => view!.convertToViewportPoint(q[0], q[1])
  async function exportPdf() {
    setMsg('Saving…')
    try {
      const pdf = await PDFDocument.load(await file.arrayBuffer())
      const pages = pdf.getPages()
      for (const o of ops) {
        const page = pages[o.p]
        if (o.k === 'rotate') page.setRotation(degrees((page.getRotation().angle + 90) % 360))
        if (o.k === 'text') page.drawText(o.text, { x: o.a[0], y: o.a[1], size: 14, rotate: degrees(o.rot), color: rgb(0, 0, 0) })
        if (o.k === 'box') page.drawRectangle({ x: Math.min(o.a[0], o.b[0]), y: Math.min(o.a[1], o.b[1]), width: Math.abs(o.a[0] - o.b[0]), height: Math.abs(o.a[1] - o.b[1]), color: rgb(1, .85, 0), opacity: .35 })
        if (o.k === 'pen') o.pts.slice(1).forEach((q, i) => page.drawLine({ start: { x: o.pts[i][0], y: o.pts[i][1] }, end: { x: q[0], y: q[1] }, thickness: 2, color: rgb(.1, .2, .7), lineCap: LineCapStyle.Round }))
      }
      for (let i = pages.length - 1; i >= 0; i--) if (!kept.includes(i)) pdf.removePage(i)
      const out = new File([await pdf.save() as BlobPart], file.name.replace(/\.pdf$/i, '') + '-edited.pdf', { type: 'application/pdf' })
      await remember(out); save(out); setMsg(`Saved a new copy: ${out.name}`)
    } catch (e) { setMsg(`Could not save. Added text supports English and Western European letters only, and locked PDFs cannot be edited. (${(e as Error).message})`) }
  }
  return <>
    <div className="bar">
      {([['view', 'Scroll'], ['text', 'Text'], ['box', 'Highlight'], ['pen', 'Draw / Sign']] as const).map(([id, label]) =>
        <button key={id} aria-pressed={tool === id} onClick={() => setTool(id)}>{label}</button>)}
    </div>
    {tool === 'text' && <input aria-label="Text to add" placeholder="Type, then tap the page" value={text} onChange={e => setText(e.target.value)} />}
    <div className="sheet">
      <canvas ref={canvas} />
      {view && <svg viewBox={`0 0 ${view.width} ${view.height}`} style={{ touchAction: tool === 'view' ? 'auto' : 'none' }}
        onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={() => setLive(undefined)}>
        {[...ops, ...(live ? [live] : [])].filter(o => o.p === p).map((o, i) => {
          if (o.k === 'text') { const [x, y] = at(o.a); return <text key={i} x={x} y={y} fontSize={21} fontFamily="Helvetica,Arial" transform={`rotate(${view.rotation - o.rot} ${x} ${y})`}>{o.text}</text> }
          if (o.k === 'box') { const a = at(o.a), b = at(o.b); return <rect key={i} x={Math.min(a[0], b[0])} y={Math.min(a[1], b[1])} width={Math.abs(a[0] - b[0])} height={Math.abs(a[1] - b[1])} fill="#ffd900" opacity=".35" /> }
          if (o.k === 'pen') return <polyline key={i} points={o.pts.map(q => at(q).join()).join(' ')} fill="none" stroke="#1a33b3" strokeWidth="3" strokeLinecap="round" />
          return null
        })}
      </svg>}
    </div>
    <div className="bar">
      <button disabled={n <= 0} onClick={() => setN(n - 1)}>Previous</button><span>{Math.min(n, kept.length - 1) + 1} / {kept.length}</span>
      <button disabled={n >= kept.length - 1} onClick={() => setN(n + 1)}>Next</button>
      <button onClick={() => add({ k: 'rotate', p })}>Rotate</button>
      <button disabled={kept.length < 2} onClick={() => { add({ k: 'delete', p }); setN(Math.min(n, kept.length - 2)) }}>Delete page</button>
      <button disabled={!ops.length} onClick={() => { setRedo([...redo, ops[ops.length - 1]]); setOps(ops.slice(0, -1)) }}>Undo</button>
      <button disabled={!redo.length} onClick={() => { setOps([...ops, redo[redo.length - 1]]); setRedo(redo.slice(0, -1)) }}>Redo</button>
    </div>
    <button className="main" disabled={!ops.length} onClick={exportPdf}>Save edited copy</button>
    <p role="status">{msg}</p>
  </>
}

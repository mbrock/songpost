import { writeFileSync } from "fs"
import { createCanvas } from "@napi-rs/canvas"
import WASI from "../src/wasi"

function parsePacket(u8: Uint8Array) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength)
  let pos = 0
  const slices = dv.getUint32(pos, true)
  pos += 4
  if (slices !== 4) throw new Error(`expected 4 slices, got ${slices}`)
  const out: Uint8Array[] = []
  for (let i = 0; i < 4; i++) {
    const len = dv.getUint32(pos, true)
    pos += 4
    out.push(new Uint8Array(u8.buffer, u8.byteOffset + pos, len))
    pos += len
    pos += (4 - (len % 4)) % 4
  }
  return out
}

function replay(
  points: Uint8Array,
  rgbs: Uint8Array,
  tags: Uint8Array,
  data: Uint8Array,
  ctx: any,
) {
  const pts = new Int16Array(
    points.buffer,
    points.byteOffset,
    points.byteLength / 2,
  )
  const t16 = new Uint16Array(
    tags.buffer,
    tags.byteOffset,
    tags.byteLength / 2,
  )
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  enum Tag {
    FillRect,
    ClearRect,
    SetFillStyle,
    SetStrokeStyle,
    SetLineWidth,
    BeginPath,
    ClosePath,
    MoveTo,
    LineTo,
    ArcTo,
    BezierCurveTo,
    Fill,
    Stroke,
    Save,
    Restore,
    Translate,
    Rotate,
    Scale,
    CreateLinearGradient,
    AddColorStop,
    SetFillGradient,
    SetStrokeGradient,
  }
  let pos = 0
  let grad: CanvasGradient | null = null
  for (let i = 0; i < t16.length; i++) {
    const tag = t16[i]
    const a = dv.getUint16(pos, true)
    const b = dv.getUint16(pos + 2, true)
    const c = dv.getUint16(pos + 4, true)
    const d = dv.getUint16(pos + 6, true)
    pos += 8
    switch (tag) {
      case Tag.FillRect: {
        const x1 = pts[a * 2],
          y1 = pts[a * 2 + 1]
        const x2 = pts[b * 2],
          y2 = pts[b * 2 + 1]
        ctx.fillRect(x1, y1, x2 - x1, y2 - y1)
        break
      }
      case Tag.ClearRect: {
        const x1 = pts[a * 2],
          y1 = pts[a * 2 + 1]
        const x2 = pts[b * 2],
          y2 = pts[b * 2 + 1]
        ctx.clearRect(x1, y1, x2 - x1, y2 - y1)
        break
      }
      case Tag.SetFillStyle:
      case Tag.SetStrokeStyle: {
        const rgb = a
        const alpha = b / 65535
        const r = rgbs[rgb * 3]
        const g = rgbs[rgb * 3 + 1]
        const bl = rgbs[rgb * 3 + 2]
        const color = `rgba(${r},${g},${bl},${alpha})`
        if (tag === Tag.SetFillStyle) ctx.fillStyle = color
        else ctx.strokeStyle = color
        break
      }
      case Tag.SetLineWidth:
        ctx.lineWidth = a
        break
      case Tag.BeginPath:
        ctx.beginPath()
        break
      case Tag.ClosePath:
        ctx.closePath()
        break
      case Tag.MoveTo:
        ctx.moveTo(pts[a * 2], pts[a * 2 + 1])
        break
      case Tag.LineTo:
        ctx.lineTo(pts[a * 2], pts[a * 2 + 1])
        break
      case Tag.ArcTo:
        ctx.arcTo(pts[a * 2], pts[a * 2 + 1], pts[b * 2], pts[b * 2 + 1], c)
        break
      case Tag.BezierCurveTo:
        ctx.bezierCurveTo(
          pts[a * 2],
          pts[a * 2 + 1],
          pts[b * 2],
          pts[b * 2 + 1],
          pts[c * 2],
          pts[c * 2 + 1],
        )
        break
      case Tag.Fill:
        ctx.fill()
        break
      case Tag.Stroke:
        ctx.stroke()
        break
      case Tag.Save:
        ctx.save()
        break
      case Tag.Restore:
        ctx.restore()
        break
      case Tag.Translate:
        ctx.translate(pts[a * 2], pts[a * 2 + 1])
        break
      case Tag.Rotate:
        ctx.rotate(pts[a * 2])
        break
      case Tag.Scale:
        // Scale factors encoded as i16 integers (e.g., 1, -1)
        ctx.scale(pts[a * 2], pts[a * 2 + 1])
        break
      case Tag.CreateLinearGradient:
        grad = ctx.createLinearGradient(
          pts[a * 2],
          pts[a * 2 + 1],
          pts[b * 2],
          pts[b * 2 + 1],
        )
        break
      case Tag.AddColorStop:
        if (grad)
          grad.addColorStop(
            a / 65535,
            `rgb(${rgbs[b * 3]},${rgbs[b * 3 + 1]},${rgbs[b * 3 + 2]})`,
          )
        break
      case Tag.SetFillGradient:
        if (grad) ctx.fillStyle = grad
        break
      case Tag.SetStrokeGradient:
        if (grad) ctx.strokeStyle = grad
        break
    }
  }
}

async function main() {
  const width = 800,
    height = 400
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext("2d")

  const wasi = new WASI()
  let frame: Uint8Array | null = null
  wasi.setCanvasProcessor((buffer: ArrayBuffer, length: number) => {
    frame = new Uint8Array(buffer, 0, length)
  })

  const imports = { wasi_snapshot_preview1: wasi.exports(), env: {} }
  const bytes = await Bun.file("./zig-out/bin/spectrum.wasm").arrayBuffer()
  const { instance } = await WebAssembly.instantiate(bytes, imports)
  const memory = (instance.exports as any).memory as WebAssembly.Memory
  wasi.setMemory(memory)
  ;(instance.exports as any)._initialize()
  ;(instance.exports as any).spectrum_init(0)
  ;(instance.exports as any).spectrum_set_canvas_size(width, height)

  const N = 512
  const data = new Uint8Array(N)
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1)
    data[i] = Math.round(Math.max(0, Math.sin(t * Math.PI)) * 255)
  }
  const ptr = 1024
  new Uint8Array(memory.buffer, ptr, N).set(data)
  ;(instance.exports as any).spectrum_draw_arc(0, ptr, N)
  if (!frame) throw new Error("no frame captured")
  const [points, rgbs, tags, payload] = parsePacket(frame)
  replay(points, rgbs, tags, payload, ctx)
  writeFileSync("arc_out.png", await canvas.encode("png"))
  console.log("Wrote arc_out.png via @napi-rs/canvas")
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})

// Canvas data-oriented format processor
// Reads the new MultiArrayList-based command stream

import {
  CanvasMetapacketReader,
  createVec2Accessor,
  createRgbAccessor,
} from "./metapacket-reader"

export class PacketAccumulator {
  private generator: Generator<number, Uint8Array[], Uint8Array> | null = null
  private pendingData = new Uint8Array(0)
  private onFrame: ((slices: Uint8Array[]) => void) | null = null

  constructor(onFrame: (slices: Uint8Array[]) => void) {
    this.onFrame = onFrame
    this.reset()
  }

  // The beautiful generator state machine - returns array of slices
  private *packetStateMachine(): Generator<number, Uint8Array[], Uint8Array> {
    while (true) {
      // Read metaslice header (4 bytes)
      const headerBytes = yield* this.readExactly(4)
      const headerView = new DataView(
        headerBytes.buffer,
        headerBytes.byteOffset,
        4,
      )
      const sliceCount = headerView.getUint32(0, true)

      const slices: Uint8Array[] = []

      // Read each slice
      for (let i = 0; i < sliceCount; i++) {
        // Read slice length
        const lengthBytes = yield* this.readExactly(4)
        const lengthView = new DataView(
          lengthBytes.buffer,
          lengthBytes.byteOffset,
          4,
        )
        const sliceLength = lengthView.getUint32(0, true)

        // Read slice data
        const sliceData = yield* this.readExactly(sliceLength)
        slices.push(sliceData)

        // Skip padding bytes to maintain 4-byte alignment
        const padding = (4 - (sliceLength % 4)) % 4
        if (padding > 0) {
          const paddingBytes = yield* this.readExactly(padding)
        }
      }

      // Return array of slices directly - no reconstruction!
      return slices
    }
  }

  // Helper generator to read exactly N bytes
  private *readExactly(n: number): Generator<number, Uint8Array, Uint8Array> {
    while (this.pendingData.length < n) {
      // Request more data - yield how many bytes we still need
      const newData = yield n - this.pendingData.length

      // Append new data to pending
      const combined = new Uint8Array(
        this.pendingData.length + newData.length,
      )
      combined.set(this.pendingData)
      combined.set(newData, this.pendingData.length)
      this.pendingData = combined
    }

    // Extract exactly n bytes
    const result = this.pendingData.slice(0, n)
    this.pendingData = this.pendingData.slice(n)

    return result
  }

  // Feed data to the generator
  addChunk(chunk: ArrayBuffer) {
    const data = new Uint8Array(chunk)

    if (!this.generator) {
      this.reset()
    }

    let toFeed = data

    while (toFeed.length > 0) {
      const result = this.generator!.next(toFeed)

      if (result.done) {
        // Frame complete! Got array of slices
        if (this.onFrame) {
          this.onFrame(result.value)
        }

        // Start new frame
        this.generator = this.packetStateMachine()
        this.generator.next() // Initialize to first yield

        // Continue feeding if we have more data
        toFeed = this.pendingData
        this.pendingData = new Uint8Array(0)
      } else {
        // Generator is requesting more data
        // result.value is how many bytes it needs
        break
      }
    }
  }

  reset() {
    this.generator = this.packetStateMachine()
    this.generator.next() // Initialize to first yield
    this.pendingData = new Uint8Array(0)
  }

  // Debug info
  getState() {
    return {
      pendingBytes: this.pendingData.length,
      isActive: this.generator !== null,
    }
  }
}

// Integration with canvas processor - directly use slices!
export function createCanvasPacketHandler(
  onFrame: (
    points: Int16Array,
    rgbs: Uint8Array,
    tags: Uint16Array,
    data: Uint8Array,
  ) => void,
) {
  return new PacketAccumulator((slices: Uint8Array[]) => {
    if (slices.length !== 4) {
      console.error(`Expected 4 slices, got ${slices.length}`)
      return
    }

    // Create typed views directly on the slice buffers
    // Slice 0: Points (Vec2 = i16 pairs)
    const points = new Int16Array(
      slices[0].buffer,
      slices[0].byteOffset,
      slices[0].byteLength / 2,
    )

    // Slice 1: RGBs (raw bytes)
    const rgbs = slices[1]

    // Slice 2: Tags (raw bytes for now, could be u16)
    const tags = new Uint16Array(
      slices[2].buffer,
      slices[2].byteOffset,
      slices[2].byteLength / 2,
    )

    // Slice 3: Command data (raw bytes)
    const data = slices[3]

    onFrame(points, rgbs, tags, data)
  })
}

// Command tag enum matching Zig
enum CommandTag {
  FillRect = 0,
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

export class CanvasDataProcessor {
  private canvases: (CanvasRenderingContext2D | null)[] = []
  private gradients: (CanvasGradient | null)[] = []

  addCanvas(ctx: CanvasRenderingContext2D): number {
    const ref = this.canvases.length
    this.canvases.push(ctx)
    this.gradients.push(null)
    return ref
  }

  removeCanvas(ref: number) {
    if (ref >= 0 && ref < this.canvases.length) {
      this.canvases[ref] = null
      this.gradients[ref] = null
    }
  }

  // Process complete frame from metapacket
  processFrame(
    points: Int16Array,
    rgbs: Uint8Array,
    tags: Uint16Array,
    data: Uint8Array,
    canvasRef: number = 0,
  ) {
    // Create accessors for structured data
    const pointAccessor = createVec2Accessor(points)
    const rgbAccessor = createRgbAccessor(rgbs)

    const ctx = this.canvases[canvasRef]
    if (!ctx) {
      console.warn(`Canvas ${canvasRef} not found`)
      return
    }

    // Process commands using the typed arrays
    const dataView = new DataView(
      data.buffer,
      data.byteOffset,
      data.byteLength,
    )
    let dataPos = 0

    for (let i = 0; i < tags.length; i++) {
      const tag = tags[i]
      this.executeCommand(
        ctx,
        tag,
        dataView,
        dataPos,
        pointAccessor,
        rgbAccessor,
        canvasRef,
      )

      // Advance dataPos based on command type
      dataPos += this.getCommandDataSize(tag)
    }
  }

  private getCommandDataSize(tag: CommandTag): number {
    // Fixed-size union payload: 8 bytes (four u16s) per command.
    // Matches Zig MultiArrayList(Command) serialization.
    return 8
  }

  private executeCommand(
    ctx: CanvasRenderingContext2D,
    tag: CommandTag,
    dataView: DataView,
    dataPos: number,
    pointAccessor: ReturnType<typeof createVec2Accessor>,
    rgbAccessor: ReturnType<typeof createRgbAccessor>,
    canvasRef: number,
  ) {
    // perf: avoid frame-logging inside the hot loop
    switch (tag) {
      case CommandTag.FillRect:
      case CommandTag.ClearRect: {
        const p1Idx = dataView.getUint16(dataPos, true)
        const p2Idx = dataView.getUint16(dataPos + 2, true)

        const p1 = pointAccessor.get(p1Idx)
        const p2 = pointAccessor.get(p2Idx)
        const w = p2.x - p1.x
        const h = p2.y - p1.y

        if (tag === CommandTag.FillRect) {
          ctx.fillRect(p1.x, p1.y, w, h)
        } else {
          ctx.clearRect(p1.x, p1.y, w, h)
        }
        break
      }

      case CommandTag.SetFillStyle:
      case CommandTag.SetStrokeStyle: {
        const rgbIdx = dataView.getUint16(dataPos, true)
        const alphaU16 = dataView.getUint16(dataPos + 2, true)

        // Convert f16 to f32 (simplified - proper f16 conversion needed)
        const alpha = alphaU16 / 65535

        const rgb = rgbAccessor.get(rgbIdx)
        const color = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`

        if (tag === CommandTag.SetFillStyle) {
          //console.log(`Setting fill style to ${color}`)
          ctx.fillStyle = color
        } else {
          // console.log(`Setting stroke style to ${color}`)
          ctx.strokeStyle = color
        }
        break
      }

      case CommandTag.MoveTo:
      case CommandTag.LineTo: {
        const pointIdx = dataView.getUint16(dataPos, true)

        const point = pointAccessor.get(pointIdx)
        if (tag === CommandTag.MoveTo) {
          // no per-frame logging
          ctx.moveTo(point.x, point.y)
        } else {
          // console.log(
          //   `Drawing line to (${point.x}, ${point.y}) (idx ${pointIdx})`,
          // )
          ctx.lineTo(point.x, point.y)
        }
        break
      }

      case CommandTag.ArcTo: {
        const p1Idx = dataView.getUint16(dataPos, true)
        const p2Idx = dataView.getUint16(dataPos + 2, true)
        const radiusU16 = dataView.getUint16(dataPos + 4, true)

        const p1 = pointAccessor.get(p1Idx)
        const p2 = pointAccessor.get(p2Idx)
        const radius = radiusU16

        // console.log(
        //   `Drawing arc from (${p1.x}, ${p1.y}) to (${p2.x}, ${p2.y}) with radius ${radius}`,
        // )
        ctx.arcTo(p1.x, p1.y, p2.x, p2.y, radius)
        break
      }

      case CommandTag.BezierCurveTo: {
        const cp1Idx = dataView.getUint16(dataPos, true)
        const cp2Idx = dataView.getUint16(dataPos + 2, true)
        const endIdx = dataView.getUint16(dataPos + 4, true)

        const cp1 = pointAccessor.get(cp1Idx)
        const cp2 = pointAccessor.get(cp2Idx)
        const end = pointAccessor.get(endIdx)

        // console.log(
        //   `Drawing bezier curve from (${cp1.x}, ${cp1.y}) to (${cp2.x}, ${cp2.y}) with control points (${cp1.x}, ${cp1.y}) and (${cp2.x}, ${cp2.y})`,
        // )
        ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, end.x, end.y)
        break
      }

      case CommandTag.SetLineWidth: {
        const widthU16 = dataView.getUint16(dataPos, true)

        const width = widthU16
        //console.log(`Setting line width to ${width}`)
        ctx.lineWidth = width
        break
      }

      case CommandTag.Translate:
      case CommandTag.Scale: {
        const vecIdx = dataView.getUint16(dataPos, true)

        const vec = pointAccessor.get(vecIdx)
        if (tag === CommandTag.Translate) {
          //console.log(`Translating canvas by (${vec.x}, ${vec.y})`)
          ctx.translate(vec.x, vec.y)
        } else {
          // Our protocol encodes scale factors as i16 integers
          // (1, -1) for mirroring.
          ctx.scale(vec.x, vec.y)
        }
        break
      }

      case CommandTag.Rotate: {
        const angle = dataView.getFloat32(dataPos, true)
        ctx.rotate(angle)
        break
      }

      case CommandTag.CreateLinearGradient: {
        const p1Idx = dataView.getUint16(dataPos, true)
        const p2Idx = dataView.getUint16(dataPos + 2, true)

        const p1 = pointAccessor.get(p1Idx)
        const p2 = pointAccessor.get(p2Idx)

        const gradient = ctx.createLinearGradient(p1.x, p1.y, p2.x, p2.y)
        this.gradients[canvasRef] = gradient
        // console.log(
        //   `Created linear gradient from (${p1.x}, ${p1.y}) to (${p2.x}, ${p2.y})`,
        // )
        break
      }

      case CommandTag.AddColorStop: {
        const positionU16 = dataView.getUint16(dataPos, true)
        const rgbIdx = dataView.getUint16(dataPos + 2, true)

        const position = positionU16 / 65535.0
        const rgb = rgbAccessor.get(rgbIdx)

        const gradient = this.gradients[canvasRef]
        if (gradient) {
          // console.log(
          //   `Adding color stop at position ${position} with color ${rgb.r}, ${rgb.g}, ${rgb.b}`,
          // )
          gradient.addColorStop(
            position,
            `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 1.0)`,
          )
        }
        break
      }

      case CommandTag.SetFillGradient: {
        const gradient = this.gradients[canvasRef]

        if (gradient) {
          //console.log("Setting fill gradient to", gradient)
          ctx.fillStyle = gradient
        }
        break
      }

      case CommandTag.SetStrokeGradient: {
        const gradient = this.gradients[canvasRef]
        if (gradient) {
          //console.log("Setting stroke gradient to", gradient)
          ctx.strokeStyle = gradient
        }
        break
      }

      case CommandTag.BeginPath:
        ctx.beginPath()
        break

      case CommandTag.ClosePath:
        ctx.closePath()
        break

      case CommandTag.Fill:
        // console.log("Filling canvas")
        ctx.fill()
        break

      case CommandTag.Stroke:
        // console.log("Stroking canvas")
        ctx.stroke()
        break

      case CommandTag.Save:
        //console.log("Saving canvas state")
        ctx.save()
        break

      case CommandTag.Restore:
        //console.log("Restoring canvas state")
        ctx.restore()
        break

      default:
        console.warn(`Unknown command tag: ${tag}`)
    }
  }

  // Process data-oriented command buffer (old interface for compatibility)
  executeCommands(
    buffer: ArrayBuffer,
    length: number,
    canvasRef: number = 0,
  ) {
    // This is now handled by packet accumulator and processFrame
    console.warn(
      "executeCommands called directly - should use packet accumulator",
    )
  }
}

// Factory function for WASI integration with packet accumulator
export function createCanvasDataProcessor(): {
  processor: CanvasDataProcessor
  accumulator: PacketAccumulator
} {
  const processor = new CanvasDataProcessor()

  // Create packet accumulator that directly provides slices
  const accumulator = createCanvasPacketHandler(
    (points, rgbs, tags, data) => {
      // Process the frame with default canvas (0)
      processor.processFrame(points, rgbs, tags, data, 0)
    },
  )

  return {
    processor,
    accumulator,
  }
}

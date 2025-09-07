// Canvas data-oriented format processor
// Reads the new MultiArrayList-based command stream

import {
  PacketAccumulator,
  createCanvasPacketHandler,
} from "./packet-accumulator"
import {
  CanvasMetapacketReader,
  createVec2Accessor,
  createRgbAccessor,
} from "./metapacket-reader"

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
    return 8 // 3 u16s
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
    //console.log("op", CommandTag[tag], "at", dataPos)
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
          ctx.fillRect(p1.x, p1.y, w, h * 100)
        } else {
          ctx.clearRect(p1.x, p1.y, w, h * 100)
        }
        break
      }

      case CommandTag.SetFillStyle:
      case CommandTag.SetStrokeStyle: {
        const rgbIdx = dataView.getUint16(dataPos, true)
        const alphaU16 = dataView.getUint16(dataPos + 2, true)

        // Convert f16 to f32 (simplified - proper f16 conversion needed)
        const alpha = 1

        const rgb = rgbAccessor.get(rgbIdx)
        const color = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`

        if (tag === CommandTag.SetFillStyle) {
          ctx.fillStyle = color
        } else {
          ctx.strokeStyle = color
        }
        break
      }

      case CommandTag.MoveTo:
      case CommandTag.LineTo: {
        const pointIdx = dataView.getUint16(dataPos, true)

        const point = pointAccessor.get(pointIdx)
        if (tag === CommandTag.MoveTo) {
          ctx.moveTo(point.x, point.y)
        } else {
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
        const radius = radiusU16 / 100.0 // Simplified f16 conversion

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

        ctx.bezierCurveTo(cp1.x, cp1.y, cp2.x, cp2.y, end.x, end.y)
        break
      }

      case CommandTag.SetLineWidth: {
        const widthU16 = dataView.getUint16(dataPos, true)

        const width = widthU16 / 100.0 // Simplified f16 conversion
        ctx.lineWidth = width
        break
      }

      case CommandTag.Translate:
      case CommandTag.Scale: {
        const vecIdx = dataView.getUint16(dataPos, true)

        const vec = pointAccessor.get(vecIdx)
        if (tag === CommandTag.Translate) {
          ctx.translate(vec.x, vec.y)
        } else {
          // Scale factors stored as fixed point
          ctx.scale(vec.x / 100.0, vec.y / 100.0)
        }
        break
      }

      case CommandTag.CreateLinearGradient: {
        const p1Idx = dataView.getUint16(dataPos, true)
        const p2Idx = dataView.getUint16(dataPos + 2, true)

        const p1 = pointAccessor.get(p1Idx)
        const p2 = pointAccessor.get(p2Idx)

        this.gradients[canvasRef] = ctx.createLinearGradient(
          p1.x,
          p1.y,
          p2.x,
          p2.y,
        )
        break
      }

      case CommandTag.AddColorStop: {
        const positionU16 = dataView.getUint16(dataPos, true)
        const rgbIdx = dataView.getUint16(dataPos + 2, true)

        const position = positionU16 / 65535.0
        const rgb = rgbAccessor.get(rgbIdx)

        const gradient = this.gradients[canvasRef]
        if (gradient) {
          // Assuming full opacity for gradient stops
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
          ctx.fillStyle = gradient
        }
        break
      }

      case CommandTag.SetStrokeGradient: {
        const gradient = this.gradients[canvasRef]
        if (gradient) {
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
        ctx.fill()
        break

      case CommandTag.Stroke:
        ctx.stroke()
        break

      case CommandTag.Save:
        ctx.save()
        break

      case CommandTag.Restore:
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

  // Helper for proper f16 to f32 conversion
  private convertF16ToF32(f16: number): number {
    // Simplified conversion - proper implementation would handle:
    // - Sign bit (bit 15)
    // - Exponent (bits 10-14)
    // - Mantissa (bits 0-9)
    // For now just treating as fixed point
    return f16 / 1000.0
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

// Command opcodes matching the Zig enum
enum CanvasOp {
  FILL_RECT = 0,
  CLEAR_RECT,
  SET_FILL_STYLE,
  SAVE,
  RESTORE,
  TRANSLATE,
  SCALE,
  BEGIN_PATH,
  MOVE_TO,
  LINE_TO,
  ARC_TO,
  BEZIER_CURVE_TO,
  CLOSE_PATH,
  FILL,
  STROKE,
  CREATE_LINEAR_GRADIENT,
  ADD_COLOR_STOP,
  SET_FILL_GRADIENT,
  SET_STROKE_GRADIENT,
  SET_LINE_WIDTH,
}

export class CanvasCommandProcessor {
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

  // Process a command buffer in one tight loop
  executeCommands(buffer: ArrayBuffer, length: number) {
    // Only log in debug mode or for small buffers
    if (length < 100) {
      console.log(`[CanvasCmd] Executing ${length} bytes of commands`)
    }

    const view = new DataView(buffer)
    let pos = 0
    let commandCount = 0

    while (pos < length) {
      // Check if we have enough bytes for header (1 byte op + 4 bytes canvas_ref)
      if (pos + 5 > length) {
        console.warn(
          `Incomplete command header at position ${pos}, only ${length - pos} bytes remaining`,
        )
        break
      }

      // Read header (1 byte op + 4 bytes canvas_ref)
      const op = view.getUint8(pos)
      pos += 1

      const canvasRef = view.getInt32(pos, true)
      pos += 4
      commandCount++

      const ctx = this.canvases[canvasRef]
      if (!ctx) {
        // Skip this command if canvas doesn't exist
        pos = this.skipCommand(op, view, pos)
        continue
      }

      // Calculate required bytes for this command
      const requiredBytes = this.getCommandSize(op)
      if (pos + requiredBytes > length) {
        console.warn(
          `[CanvasCmd] ERROR: Incomplete command data for op ${op} at position ${pos}, need ${requiredBytes} bytes but only ${length - pos} remaining`,
        )
        break
      }

      // Process command based on opcode
      switch (op) {
        case CanvasOp.FILL_RECT: {
          const x = view.getFloat32(pos, true)
          pos += 4
          const y = view.getFloat32(pos, true)
          pos += 4
          const w = view.getFloat32(pos, true)
          pos += 4
          const h = view.getFloat32(pos, true)
          pos += 4
          ctx.fillRect(x, y, w, h)
          break
        }

        case CanvasOp.CLEAR_RECT: {
          const x = view.getFloat32(pos, true)
          pos += 4
          const y = view.getFloat32(pos, true)
          pos += 4
          const w = view.getFloat32(pos, true)
          pos += 4
          const h = view.getFloat32(pos, true)
          pos += 4
          ctx.clearRect(x, y, w, h)
          break
        }

        case CanvasOp.SET_FILL_STYLE: {
          const r = view.getUint8(pos)
          pos += 1
          const g = view.getUint8(pos)
          pos += 1
          const b = view.getUint8(pos)
          pos += 1
          const a = view.getFloat32(pos, true)
          pos += 4
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`
          break
        }

        case CanvasOp.SAVE:
          ctx.save()
          break

        case CanvasOp.RESTORE:
          ctx.restore()
          break

        case CanvasOp.TRANSLATE: {
          const x = view.getFloat32(pos, true)
          pos += 4
          const y = view.getFloat32(pos, true)
          pos += 4
          ctx.translate(x, y)
          break
        }

        case CanvasOp.SCALE: {
          const x = view.getFloat32(pos, true)
          pos += 4
          const y = view.getFloat32(pos, true)
          pos += 4
          ctx.scale(x, y)
          break
        }

        case CanvasOp.BEGIN_PATH:
          ctx.beginPath()
          break

        case CanvasOp.MOVE_TO: {
          const x = view.getFloat32(pos, true)
          pos += 4
          const y = view.getFloat32(pos, true)
          pos += 4
          ctx.moveTo(x, y)
          break
        }

        case CanvasOp.LINE_TO: {
          const x = view.getFloat32(pos, true)
          pos += 4
          const y = view.getFloat32(pos, true)
          pos += 4
          ctx.lineTo(x, y)
          break
        }

        case CanvasOp.ARC_TO: {
          const x1 = view.getFloat32(pos, true)
          pos += 4
          const y1 = view.getFloat32(pos, true)
          pos += 4
          const x2 = view.getFloat32(pos, true)
          pos += 4
          const y2 = view.getFloat32(pos, true)
          pos += 4
          const radius = view.getFloat32(pos, true)
          pos += 4
          ctx.arcTo(x1, y1, x2, y2, radius)
          break
        }

        case CanvasOp.BEZIER_CURVE_TO: {
          const cp1x = view.getFloat32(pos, true)
          pos += 4
          const cp1y = view.getFloat32(pos, true)
          pos += 4
          const cp2x = view.getFloat32(pos, true)
          pos += 4
          const cp2y = view.getFloat32(pos, true)
          pos += 4
          const x = view.getFloat32(pos, true)
          pos += 4
          const y = view.getFloat32(pos, true)
          pos += 4
          ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y)
          break
        }

        case CanvasOp.CLOSE_PATH:
          ctx.closePath()
          break

        case CanvasOp.FILL:
          ctx.fill()
          break

        case CanvasOp.STROKE:
          ctx.stroke()
          break

        case CanvasOp.CREATE_LINEAR_GRADIENT: {
          const x0 = view.getFloat32(pos, true)
          pos += 4
          const y0 = view.getFloat32(pos, true)
          pos += 4
          const x1 = view.getFloat32(pos, true)
          pos += 4
          const y1 = view.getFloat32(pos, true)
          pos += 4
          this.gradients[canvasRef] = ctx.createLinearGradient(x0, y0, x1, y1)
          break
        }

        case CanvasOp.ADD_COLOR_STOP: {
          const position = view.getFloat32(pos, true)
          pos += 4
          const r = view.getUint8(pos)
          pos += 1
          const g = view.getUint8(pos)
          pos += 1
          const b = view.getUint8(pos)
          pos += 1
          const a = view.getFloat32(pos, true)
          pos += 4
          const gradient = this.gradients[canvasRef]
          if (gradient) {
            gradient.addColorStop(position, `rgba(${r}, ${g}, ${b}, ${a})`)
          }
          break
        }

        case CanvasOp.SET_FILL_GRADIENT: {
          const gradient = this.gradients[canvasRef]
          if (gradient) {
            ctx.fillStyle = gradient
          }
          break
        }

        case CanvasOp.SET_STROKE_GRADIENT: {
          const gradient = this.gradients[canvasRef]
          if (gradient) {
            ctx.strokeStyle = gradient
          }
          break
        }

        case CanvasOp.SET_LINE_WIDTH: {
          const width = view.getFloat32(pos, true)
          pos += 4
          ctx.lineWidth = width
          break
        }

        default:
          console.warn(
            `[CanvasCmd] Unknown operation: ${op} at position ${pos - 5}`,
          )
          break
      }
    }
    // Only log summary for debugging or if there were issues
    if (pos !== length && length > 0) {
      console.warn(
        `[CanvasCmd] Incomplete processing: ${commandCount} commands, stopped at ${pos}/${length} bytes`,
      )
    }
  }

  // Helper to get the size of command parameters (excluding header)
  private getCommandSize(op: CanvasOp): number {
    switch (op) {
      case CanvasOp.FILL_RECT:
      case CanvasOp.CLEAR_RECT:
      case CanvasOp.CREATE_LINEAR_GRADIENT:
        return 16 // 4 floats

      case CanvasOp.SET_FILL_STYLE:
        return 7 // 3 bytes + 1 float

      case CanvasOp.TRANSLATE:
      case CanvasOp.SCALE:
      case CanvasOp.MOVE_TO:
      case CanvasOp.LINE_TO:
        return 8 // 2 floats

      case CanvasOp.ARC_TO:
        return 20 // 5 floats

      case CanvasOp.BEZIER_CURVE_TO:
        return 24 // 6 floats

      case CanvasOp.ADD_COLOR_STOP:
        return 11 // 1 float + 3 bytes + 1 float

      case CanvasOp.SET_LINE_WIDTH:
        return 4 // 1 float

      case CanvasOp.SAVE:
      case CanvasOp.RESTORE:
      case CanvasOp.BEGIN_PATH:
      case CanvasOp.CLOSE_PATH:
      case CanvasOp.FILL:
      case CanvasOp.STROKE:
      case CanvasOp.SET_FILL_GRADIENT:
      case CanvasOp.SET_STROKE_GRADIENT:
        return 0 // No additional params

      default:
        console.warn(`[CanvasCmd] Unknown command size for op: ${op}`)
        return 0
    }
  }

  // Helper to skip a command when canvas doesn't exist
  private skipCommand(op: CanvasOp, view: DataView, pos: number): number {
    return pos + this.getCommandSize(op)
  }
}

// Factory function to create the processor with WASM integration
export function createCanvasCommandProcessor(
  wasmMemory: WebAssembly.Memory,
): {
  processor: CanvasCommandProcessor
  executeCommandsHandler: (bufferPtr: number, bufferLen: number) => void
} {
  const processor = new CanvasCommandProcessor()

  // This is the function that WASM will call
  const executeCommandsHandler = (bufferPtr: number, bufferLen: number) => {
    // Copy the command buffer from WASM memory
    const wasmArray = new Uint8Array(wasmMemory.buffer, bufferPtr, bufferLen)

    // Create a copy because WASM memory can be invalidated
    const buffer = new ArrayBuffer(bufferLen)
    const copy = new Uint8Array(buffer)
    copy.set(wasmArray)

    // Process all commands in one go
    processor.executeCommands(buffer, bufferLen)
  }

  return {
    processor,
    executeCommandsHandler,
  }
}

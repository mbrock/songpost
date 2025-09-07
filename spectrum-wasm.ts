import spectrumBytecode from "./zig-out/bin/spectrum.wasm.base64"
import {
  createCanvasCommandProcessor,
  CanvasCommandProcessor,
} from "./canvas-cmd-processor"
import WASI from "./wasi"

export class SpectrumWasm {
  private instance: WebAssembly.Instance | null = null
  private canvases: (CanvasRenderingContext2D | null)[] = []
  private gradients: (CanvasGradient | null)[] = []
  private dataArray: Uint8Array<ArrayBuffer> | null = null
  private commandProcessor: CanvasCommandProcessor | null = null
  private wasi: WASI | null = null

  async initialize(canvas: HTMLCanvasElement, analyser: AnalyserNode) {
    const ctx = canvas.getContext("2d")!

    // Add this canvas to our array and get its index
    const canvasRef = this.canvases.length
    this.canvases.push(ctx)
    this.gradients.push(null)

    // Initialize WASI
    this.wasi = new WASI()

    // Create imports for canvas functions - all now take ref as first param
    const imports = {
      wasi_snapshot_preview1: this.wasi.exports(),
      env: {
        // Individual canvas operations (kept for backwards compatibility)
        canvas_fillRect: (
          ref: number,
          x: number,
          y: number,
          w: number,
          h: number,
        ) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.fillRect(x, y, w, h)
        },
        canvas_clearRect: (
          ref: number,
          x: number,
          y: number,
          w: number,
          h: number,
        ) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.clearRect(x, y, w, h)
        },
        canvas_setFillStyle: (
          ref: number,
          r: number,
          g: number,
          b: number,
          a: number,
        ) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`
        },
        canvas_save: (ref: number) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.save()
        },
        canvas_restore: (ref: number) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.restore()
        },
        canvas_translate: (ref: number, x: number, y: number) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.translate(x, y)
        },
        canvas_scale: (ref: number, x: number, y: number) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.scale(x, y)
        },
        // Path functions
        canvas_beginPath: (ref: number) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.beginPath()
        },
        canvas_moveTo: (ref: number, x: number, y: number) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.moveTo(x, y)
        },
        canvas_lineTo: (ref: number, x: number, y: number) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.lineTo(x, y)
        },
        canvas_arcTo: (
          ref: number,
          x1: number,
          y1: number,
          x2: number,
          y2: number,
          radius: number,
        ) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.arcTo(x1, y1, x2, y2, radius)
        },
        canvas_bezierCurveTo: (
          ref: number,
          cp1x: number,
          cp1y: number,
          cp2x: number,
          cp2y: number,
          x: number,
          y: number,
        ) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y)
        },
        canvas_closePath: (ref: number) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.closePath()
        },
        canvas_fill: (ref: number) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.fill()
        },
        canvas_stroke: (ref: number) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.stroke()
        },
        // Gradient functions
        canvas_createLinearGradient: (
          ref: number,
          x0: number,
          y0: number,
          x1: number,
          y1: number,
        ) => {
          const ctx = this.canvases[ref]
          if (ctx) {
            this.gradients[ref] = ctx.createLinearGradient(x0, y0, x1, y1)
          }
        },
        canvas_addColorStop: (
          ref: number,
          position: number,
          r: number,
          g: number,
          b: number,
          a: number,
        ) => {
          const gradient = this.gradients[ref]
          if (gradient) {
            gradient.addColorStop(position, `rgba(${r}, ${g}, ${b}, ${a})`)
          }
        },
        canvas_setFillGradient: (ref: number) => {
          const ctx = this.canvases[ref]
          const gradient = this.gradients[ref]
          if (ctx && gradient) {
            ctx.fillStyle = gradient
          }
        },
        canvas_setStrokeGradient: (ref: number) => {
          const ctx = this.canvases[ref]
          const gradient = this.gradients[ref]
          if (ctx && gradient) {
            ctx.strokeStyle = gradient
          }
        },
        canvas_setLineWidth: (ref: number, width: number) => {
          const ctx = this.canvases[ref]
          if (ctx) ctx.lineWidth = width
        },
      },
    }

    const result = await WebAssembly.instantiate(spectrumBytecode, imports)

    this.instance = result.instance

    // Set memory for WASI
    const memory = this.instance.exports.memory as WebAssembly.Memory
    this.wasi!.setMemory(memory)

    // Create the command processor and give it our canvases
    this.commandProcessor = new CanvasCommandProcessor()

    // Connect WASI to the canvas command processor
    this.wasi!.setCanvasProcessor((buffer: ArrayBuffer, length: number) => {
      this.commandProcessor!.executeCommands(buffer, length)
    })
    // Add all existing canvases to the command processor
    for (let i = 0; i < this.canvases.length; i++) {
      const canvas = this.canvases[i]
      if (canvas) {
        this.commandProcessor.addCanvas(canvas)
      }
    }

    // console.log("WASM exports:", Object.keys(this.instance.exports))

    // Initialize with canvas ref
    const initFn = this.instance.exports.spectrum_init as Function | undefined
    if (initFn) {
      initFn(canvasRef)
    }

    // Set canvas size in WASM
    const setSize = this.instance.exports.spectrum_set_canvas_size as Function
    setSize(canvas.width, canvas.height)

    // Allocate array for frequency data
    this.dataArray = new Uint8Array(analyser.frequencyBinCount)

    // Store canvas ref for later use
    return canvasRef
  }

  draw(analyser: AnalyserNode, canvasRef: number = 0) {
    if (!this.instance || !this.dataArray) return

    // Get frequency data
    analyser.getByteFrequencyData(this.dataArray)

    // Get WASM memory
    const memory = this.instance.exports.memory as WebAssembly.Memory

    // Allocate space in WASM memory for the data
    const allocFn = this.instance.exports.spectrum_alloc as
      | Function
      | undefined
    let dataPtr: number

    if (allocFn) {
      // If Zig provides an allocator
      dataPtr = allocFn(this.dataArray.length)
    } else {
      // Simple allocation: just use a fixed offset
      dataPtr = 1024 // Skip first 1KB for WASM internals
    }

    // Copy data to WASM memory
    const wasmArray = new Uint8Array(
      memory.buffer,
      dataPtr,
      this.dataArray.length,
    )
    wasmArray.set(this.dataArray)

    // Call the arc draw function with canvas ref
    const drawArc = this.instance.exports.spectrum_draw_arc as Function
    drawArc(canvasRef, dataPtr, this.dataArray.length)
  }

  resize(width: number, height: number) {
    if (!this.instance) return

    const setSize = this.instance.exports.spectrum_set_canvas_size as Function
    setSize(width, height)
  }

  // Add a new canvas and return its reference
  addCanvas(canvas: HTMLCanvasElement): number {
    const ctx = canvas.getContext("2d")!
    const ref = this.canvases.length
    this.canvases.push(ctx)
    this.gradients.push(null)

    // Also add to command processor if it exists
    if (this.commandProcessor) {
      this.commandProcessor.addCanvas(ctx)
    }

    return ref
  }

  // Remove a canvas by reference
  removeCanvas(ref: number) {
    if (ref >= 0 && ref < this.canvases.length) {
      this.canvases[ref] = null
      this.gradients[ref] = null

      // Also remove from command processor if it exists
      if (this.commandProcessor) {
        this.commandProcessor.removeCanvas(ref)
      }
    }
  }

  // Get buffer statistics for debugging
  getBufferStats() {
    if (!this.instance) return null

    const bufferSizeFn = this.instance.exports
      .canvas_cmd_buffer_size as Function
    if (bufferSizeFn) {
      return {
        commandCount: bufferSizeFn(),
      }
    }
    return null
  }
}

// Singleton for easy usage - but now tracks canvas refs
let instance: SpectrumWasm | null = null
let defaultCanvasRef: number = 0

export async function getSpectrumWasm(): Promise<{
  wasm: SpectrumWasm
  canvasRef: number
}> {
  if (!instance) {
    instance = new SpectrumWasm()
  }
  return { wasm: instance, canvasRef: defaultCanvasRef }
}

// Initialize with a canvas and return both the instance and canvas ref
export async function initSpectrumWasm(
  canvas: HTMLCanvasElement,
  analyser: AnalyserNode,
): Promise<{ wasm: SpectrumWasm; canvasRef: number }> {
  if (!instance) {
    instance = new SpectrumWasm()
  }
  const canvasRef = await instance.initialize(canvas, analyser)
  if (defaultCanvasRef === 0) {
    defaultCanvasRef = canvasRef
  }
  return { wasm: instance, canvasRef }
}

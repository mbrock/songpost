import spectrumBytecode from "./zig-out/bin/spectrum.wasm.base64"

export class SpectrumWasm {
  private instance: WebAssembly.Instance | null = null
  private ctx: CanvasRenderingContext2D | null = null
  private dataArray: Uint8Array | null = null

  async initialize(canvas: HTMLCanvasElement, analyser: AnalyserNode) {
    this.ctx = canvas.getContext("2d")!

    // Track current gradient
    let currentGradient: CanvasGradient | null = null

    // Create imports for canvas functions
    const imports = {
      wasi_snapshot_preview1: {
        clock_time_get: (
          clockId: number,
          precision: bigint,
          timestampPtr: number,
        ) => {
          // Memory will be set after instantiation
          if (!this.instance) return 1
          const memory = this.instance.exports.memory as WebAssembly.Memory
          const view = new DataView(memory.buffer)
          const timestamp = BigInt(Date.now()) * BigInt(1000000) // Convert ms to ns
          view.setBigUint64(timestampPtr, timestamp, true)
          return 0
        },
        proc_exit: () => {},
        fd_write: () => 0,
        fd_prestat_get: () => 8,
        fd_prestat_dir_name: () => 0,
        fd_close: () => 0,
        fd_read: () => 0,
        path_open: () => 8,
        random_get: () => 0,
      },
      env: {
        canvas_fillRect: (x: number, y: number, w: number, h: number) => {
          this.ctx!.fillRect(x, y, w, h)
        },
        canvas_clearRect: (x: number, y: number, w: number, h: number) => {
          this.ctx!.clearRect(x, y, w, h)
        },
        canvas_setFillStyle: (r: number, g: number, b: number, a: number) => {
          this.ctx!.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`
        },
        canvas_save: () => {
          this.ctx!.save()
        },
        canvas_restore: () => {
          this.ctx!.restore()
        },
        canvas_translate: (x: number, y: number) => {
          this.ctx!.translate(x, y)
        },
        canvas_scale: (x: number, y: number) => {
          this.ctx!.scale(x, y)
        },
        // Path functions
        canvas_beginPath: () => {
          this.ctx!.beginPath()
        },
        canvas_moveTo: (x: number, y: number) => {
          this.ctx!.moveTo(x, y)
        },
        canvas_lineTo: (x: number, y: number) => {
          this.ctx!.lineTo(x, y)
        },
        canvas_arcTo: (
          x1: number,
          y1: number,
          x2: number,
          y2: number,
          radius: number,
        ) => {
          this.ctx!.arcTo(x1, y1, x2, y2, radius)
        },
        canvas_bezierCurveTo: (
          cp1x: number,
          cp1y: number,
          cp2x: number,
          cp2y: number,
          x: number,
          y: number,
        ) => {
          this.ctx!.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y)
        },
        canvas_closePath: () => {
          this.ctx!.closePath()
        },
        canvas_fill: () => {
          this.ctx!.fill()
        },
        canvas_stroke: () => {
          this.ctx!.stroke()
        },
        // Gradient functions
        canvas_createLinearGradient: (
          x0: number,
          y0: number,
          x1: number,
          y1: number,
        ) => {
          currentGradient = this.ctx!.createLinearGradient(x0, y0, x1, y1)
        },
        canvas_addColorStop: (
          position: number,
          r: number,
          g: number,
          b: number,
          a: number,
        ) => {
          if (currentGradient) {
            currentGradient.addColorStop(
              position,
              `rgba(${r}, ${g}, ${b}, ${a})`,
            )
          }
        },
        canvas_setFillGradient: () => {
          if (currentGradient) {
            this.ctx!.fillStyle = currentGradient
          }
        },
        canvas_setStrokeGradient: () => {
          if (currentGradient) {
            this.ctx!.strokeStyle = currentGradient
          }
        },
        canvas_setLineWidth: (width: number) => {
          this.ctx!.lineWidth = width
        },
      },
    }

    const result = await WebAssembly.instantiate(spectrumBytecode, imports)

    this.instance = result.instance

    // Update WASI imports with proper memory reference
    const memory = this.instance.exports.memory as WebAssembly.Memory
    imports.wasi_snapshot_preview1.clock_time_get = (
      clockId: number,
      precision: bigint,
      timestampPtr: number,
    ) => {
      const view = new DataView(memory.buffer)
      const timestamp = BigInt(Date.now()) * BigInt(1000000) // Convert ms to ns
      view.setBigUint64(timestampPtr, timestamp, true)
      return 0
    }

    console.log("WASM exports:", Object.keys(this.instance.exports))

    // Set canvas size in WASM
    const setSize = this.instance.exports.spectrum_set_canvas_size as Function
    setSize(canvas.width, canvas.height)

    // Allocate array for frequency data
    this.dataArray = new Uint8Array(analyser.frequencyBinCount)
  }

  draw(analyser: AnalyserNode) {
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

    // Call the arc draw function
    const drawArc = this.instance.exports.spectrum_draw_arc as Function
    drawArc(dataPtr, this.dataArray.length)
  }

  resize(width: number, height: number) {
    if (!this.instance) return

    const setSize = this.instance.exports.spectrum_set_canvas_size as Function
    setSize(width, height)
  }
}

// Singleton for easy usage
let instance: SpectrumWasm | null = null

export async function getSpectrumWasm(): Promise<SpectrumWasm> {
  if (!instance) {
    instance = new SpectrumWasm()
  }
  return instance
}

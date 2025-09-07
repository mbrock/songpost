import { createCanvasDataProcessor } from "./canvas-data-processor"
import { PacketAccumulator } from "./packet-accumulator"
import WASI from "./wasi"

export class SpectrumWasm {
  private instance: WebAssembly.Instance | null = null
  private canvases: (CanvasRenderingContext2D | null)[] = []
  private gradients: (CanvasGradient | null)[] = []
  private dataArray: Uint8Array<ArrayBuffer> | null = null
  private dataProcessor: ReturnType<typeof createCanvasDataProcessor> | null =
    null
  private wasi: WASI | null = null
  private currentCanvasRef: number = 0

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
      env: {},
    }

    // Use the debug service for stable URLs in development
    const { instance } = await WebAssembly.instantiateStreaming(
      fetch("spectrum.wasm"),
      imports,
    )

    if (!instance) {
      throw new Error("Failed to instantiate WASM module")
    }

    this.instance = instance

    // Set memory for WASI
    const memory = this.instance.exports.memory as WebAssembly.Memory
    this.wasi!.setMemory(memory)

    // Create the data processor with packet accumulator
    this.dataProcessor = createCanvasDataProcessor()

    // Connect WASI to feed data through the packet accumulator
    this.wasi!.setCanvasProcessor((buffer: ArrayBuffer, length: number) => {
      // Feed chunk to packet accumulator
      const validData = new Uint8Array(buffer, 0, length)
      this.dataProcessor!.accumulator.addChunk(
        validData.buffer.slice(
          validData.byteOffset,
          validData.byteOffset + length,
        ),
      )
    })

    // Add the canvas to the data processor
    this.dataProcessor.processor.addCanvas(ctx)
    this.currentCanvasRef = canvasRef

    // console.log("WASM exports:", Object.keys(this.instance.exports))

    const _init = this.instance.exports._initialize as Function
    _init()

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

    // Also add to data processor if it exists
    if (this.dataProcessor) {
      this.dataProcessor.processor.addCanvas(ctx)
    }

    return ref
  }

  // Remove a canvas by reference
  removeCanvas(ref: number) {
    if (ref >= 0 && ref < this.canvases.length) {
      this.canvases[ref] = null
      this.gradients[ref] = null

      // Also remove from data processor if it exists
      if (this.dataProcessor) {
        this.dataProcessor.processor.removeCanvas(ref)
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

  // Cleanup method
  cleanup() {
    // No need to revoke URLs with service worker approach
    this.instance = null
    this.canvases = []
    this.gradients = []
    this.dataArray = null
    this.dataProcessor = null
    this.wasi = null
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

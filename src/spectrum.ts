import { createCanvasDataProcessor } from "./canvas-data-processor"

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
  private dataF32: Float32Array<ArrayBuffer> | null = null
  private mode: "arc" | "bars" | "arc_safe" = "arc_safe"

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

    const debug = new URL(location.href).searchParams.get("debug") === "1"
    // Mode: allow ?mode=bars to force the legacy stable path
    const m = new URL(location.href).searchParams.get("mode")
    if (m === "bars" || m === "arc_safe" || m === "arc") this.mode = m as any

    const capture = new URL(location.href).searchParams.get("capture") === "1"

    if (debug) {
      const ver = (this.instance.exports as any).spectrum_version?.() ?? "?"
      console.log("SpectrumWASM version:", ver)
    }

    const _init = this.instance.exports._initialize as Function
    _init()

    const initFn = this.instance.exports.spectrum_init as Function | undefined
    if (initFn) {
      initFn(canvasRef)
    }

    // Set canvas size and analyser dB range in WASM
    const setSize = this.instance.exports.spectrum_set_canvas_size as Function
    setSize(canvas.width, canvas.height)

    const setDb = (this.instance.exports as any)
      .spectrum_set_db_range as Function
    if (setDb) setDb(analyser.minDecibels, analyser.maxDecibels)

    // Provide audio info and baseline processing params
    const setAudio = (this.instance.exports as any)
      .spectrum_set_audio_info as Function
    if (setAudio) setAudio(analyser.context.sampleRate, analyser.fftSize)

    const setAgc = (this.instance.exports as any).spectrum_set_agc as Function
    if (setAgc) setAgc(0.65, 0.25, 0.95, 0.6, 3.5)

    const setVocal = (this.instance.exports as any)
      .spectrum_set_vocal as Function
    if (setVocal) setVocal(2500.0, 0.9, 0.3)

    // New runtime tuning to reduce bass bias and sharpen lead ribbon
    const setMap = (this.instance.exports as any)
      .spectrum_set_mapping as Function
    const setPresence = (this.instance.exports as any)
      .spectrum_set_presence_range as Function
    const setTrackParams = (this.instance.exports as any)
      .spectrum_set_track_params as Function

    if (this.mode === "arc") {
      // Start permissive so arc_f32 never draws flat; HUD can tighten later
      setMap?.(0.6, 120.0)
      setPresence?.(200.0, 8000.0)
      setTrackParams?.(6, 12, 10, 0.0, 0.0, 0)
    } else {
      // Reasonable defaults for safe/legacy modes
      setMap?.(0.55, 220.0)
      setPresence?.(1600.0, 5200.0)
      setTrackParams?.(6, 12, 8, 0.6, 0.12, 2)
    }

    if (debug) {
      try {
        let last = 0
        const el = document.createElement("div")
        el.style.position = "fixed"
        el.style.bottom = "8px"
        el.style.left = "8px"
        el.style.padding = "4px 8px"
        el.style.background = "rgba(0,0,0,0.35)"
        el.style.color = "#fff"
        el.style.font = "12px ui-monospace, monospace"
        el.style.zIndex = "99999"
        const modeLabel =
          this.mode === "bars"
            ? "bars_u8"
            : this.mode === "arc_safe"
            ? "arc_u8"
            : "arc_f32+tracks"
        el.textContent = `viz: ${modeLabel}`
        document.body.appendChild(el)
        // Simple tuning panel
        const panel = document.createElement("div")
        panel.style.position = "fixed"
        panel.style.bottom = "8px"
        panel.style.right = "8px"
        panel.style.padding = "8px"
        panel.style.background = "rgba(0,0,0,0.35)"
        panel.style.color = "#fff"
        panel.style.font = "12px ui-monospace, monospace"
        panel.style.zIndex = "99999"
        panel.style.display = "grid"
        panel.style.gridTemplateColumns = "auto auto"
        panel.style.gap = "6px 8px"
        const add = (label: string, input: HTMLInputElement) => {
          const l = document.createElement("div")
          l.textContent = label
          panel.appendChild(l)
          panel.appendChild(input)
        }
        const make = (
          min: number,
          max: number,
          step: number,
          val: number,
          cb: (v: number) => void,
        ) => {
          const i = document.createElement("input")
          i.type = "range"
          i.min = String(min)
          i.max = String(max)
          i.step = String(step)
          i.value = String(val)
          i.oninput = () => cb(Number(i.value))
          return i as HTMLInputElement
        }
        const setPresenceRange = (this.instance.exports as any)
          .spectrum_set_presence_range as Function
        const setTrackParams = (this.instance.exports as any)
          .spectrum_set_track_params as Function
        const setMapCfg = (this.instance.exports as any)
          .spectrum_set_mapping as Function
        add(
          "presMin(Hz)",
          make(800, 6000, 50, 1600, (v) =>
            setPresenceRange?.(v, presMax.valueAsNumber),
          ),
        )
        const presMax = make(2000, 8000, 50, 5200, (v) =>
          setPresenceRange?.(presMin.valueAsNumber, v),
        ) as any
        const presMin = panel.querySelector("input[type=range]") as any
        add("presMax(Hz)", presMax)
        const stab = make(40, 95, 1, 60, (v) =>
          setTrackParams?.(6, 12, 8, v / 100, 12 / 100, 2),
        )
        add("stab(%)", stab)
        const minAge = make(0, 6, 1, 2, (v) =>
          setTrackParams?.(6, 12, 8, stab.valueAsNumber / 100, 12 / 100, v),
        )
        add("minAge(fr)", minAge)
        const alpha = make(30, 100, 1, 55, (v) => setMapCfg?.(v / 100, 220))
        add("mapAlpha", alpha)
        const setLead = (this.instance.exports as any)
          .spectrum_set_lead_style as Function
        const offset = make(0, 20, 1, 6, (v) => setLead?.(v))
        add("leadOffset", offset)
        document.body.appendChild(panel)
        const getTracks = (this.instance.exports as any)
          .spectrum_track_count as Function
        const dbgPre = (this.instance.exports as any)
          .spectrum_dbg_pre as Function
        const dbgPost = (this.instance.exports as any)
          .spectrum_dbg_post as Function
        const dbgMin = (this.instance.exports as any)
          .spectrum_dbg_dbmin as Function
        const dbgMax = (this.instance.exports as any)
          .spectrum_dbg_dbmax as Function
        const tick = () => {
          try {
            const n = getTracks?.() ?? 0
            const modeLabel2 =
              this.mode === "bars"
                ? "bars_u8"
                : this.mode === "arc_safe"
                ? "arc_u8"
                : "arc_f32+tracks"
            const pre = dbgPre?.().toFixed(3)
            const post = dbgPost?.().toFixed(3)
            const dmin = dbgMin?.().toFixed(1)
            const dmax = dbgMax?.().toFixed(1)
            el.textContent = `viz: ${modeLabel2} | tracks=${n} | pre=${pre} post=${post} dB=[${dmin},${dmax}]`
          } catch {}
          setTimeout(tick, 1000)
        }
        tick()
      } catch (err) {
        console.warn("debug HUD init failed", err)
      }
    }

    // Allocate arrays for frequency data
    this.dataArray = new Uint8Array(analyser.frequencyBinCount)
    this.dataF32 = new Float32Array(
      new ArrayBuffer(analyser.frequencyBinCount * 4),
    )

    // Store canvas ref for later use
    return canvasRef
  }

  draw(analyser: AnalyserNode, canvasRef: number = 0) {
    console.log("draw")
    if (!this.instance) return

    if (this.mode === "bars") {
      if (!this.dataArray)
        this.dataArray = new Uint8Array(analyser.frequencyBinCount)
      analyser.getByteFrequencyData(this.dataArray)
      const memory = (this.instance.exports as any)
        .memory as WebAssembly.Memory
      const dataPtr = 1024 >>> 0
      new Uint8Array(memory.buffer, dataPtr, this.dataArray.length).set(
        this.dataArray,
      )
      const drawBars = (this.instance.exports as any)
        .spectrum_draw_bars as Function
      drawBars(canvasRef, dataPtr, this.dataArray.length)
      return
    }

    if (this.mode === "arc_safe") {
      if (!this.dataF32)
        this.dataF32 = new Float32Array(
          new ArrayBuffer(analyser.frequencyBinCount * 4),
        )
      analyser.getFloatFrequencyData(this.dataF32)
      const memory = (this.instance.exports as any)
        .memory as WebAssembly.Memory
      const getPtr = (this.instance.exports as any)
        .spectrum_input_ptr_f32 as Function
      const dataPtr = getPtr?.() ?? 1024
      new Float32Array(memory.buffer, dataPtr, this.dataF32.length).set(
        this.dataF32 as unknown as ArrayLike<number>,
      )
      const drawArcSimple = (this.instance.exports as any)
        .spectrum_draw_arc_simple_f32 as Function
      drawArcSimple(canvasRef, dataPtr, this.dataF32.length)
      return
    }

    if (!this.dataF32) return

    analyser.getFloatFrequencyData(this.dataF32)

    // Get WASM memory
    const memory = this.instance.exports.memory as WebAssembly.Memory

    // Allocate space in WASM memory for the data
    // Simple allocation region
    let dataPtr = 1024 // 4-byte aligned

    // Copy raw data to WASM memory (Zig does preprocessing)
    const getPtrF = (this.instance.exports as any)
      .spectrum_input_ptr_f32 as Function
    const ptrF = getPtrF?.() ?? dataPtr
    new Float32Array(memory.buffer, ptrF, this.dataF32.length).set(
      this.dataF32 as unknown as ArrayLike<number>,
    )

    // Use arc renderer
    const drawArcF32 = (this.instance.exports as any)
      .spectrum_draw_arc_f32 as Function
    drawArcF32(canvasRef, ptrF, this.dataF32.length)

    // Optional capture for offline analysis
    if (new URL(location.href).searchParams.get("capture") === "1") {
      try {
        const dump = (this.instance.exports as any)
          .spectrum_dump_post_bins as Function
        const postLen = (this.instance.exports as any)
          .spectrum_post_len as Function
        const outPtr = getPtrF?.() ?? ptrF
        const count = dump(outPtr, 2048) as number
        const bins = Array.from(
          new Float32Array(memory.buffer, outPtr, Math.min(count, 256)),
        )
        const dbgPre = (this.instance.exports as any)
          .spectrum_dbg_pre as Function
        const dbgPost = (this.instance.exports as any)
          .spectrum_dbg_post as Function
        const dbgMin = (this.instance.exports as any)
          .spectrum_dbg_dbmin as Function
        const dbgMax = (this.instance.exports as any)
          .spectrum_dbg_dbmax as Function
        const payload = JSON.stringify({
          t: performance.now() / 1000,
          pre: dbgPre?.(),
          post: dbgPost?.(),
          db: [dbgMin?.(), dbgMax?.()],
          mode: this.mode,
          bins,
        })
        fetch("/capture", { method: "POST", body: payload })
      } catch {}
    }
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

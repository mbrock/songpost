// Generic metapacket reader for TypeScript
// Reads packet protocol and returns typed arrays
// Packet accumulator using generator for elegant state machine
// Protocol: metaslice header (u32) followed by N slices, each with length prefix and 4-byte alignment padding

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

// Type definitions for different slice types
export type SliceType =
  | { type: "u8"; array: Uint8Array }
  | { type: "u16"; array: Uint16Array }
  | { type: "u32"; array: Uint32Array }
  | { type: "i16"; array: Int16Array }
  | { type: "i32"; array: Int32Array }
  | { type: "f32"; array: Float32Array }
  | { type: "vec2"; array: Int16Array } // i16 pairs
  | { type: "rgb"; array: Uint8Array } // u8 triplets
  | { type: "raw"; array: Uint8Array } // Raw bytes

// Type-safe slice descriptor
export interface SliceDescriptor<T extends SliceType["type"]> {
  type: T
  elementSize: number
  createView: (buffer: ArrayBufferLike, offset: number, length: number) => any
}

// Slice descriptors for common types
export const SliceTypes = {
  u8: {
    type: "u8",
    elementSize: 1,
    createView: (b: ArrayBufferLike, o: number, l: number) =>
      new Uint8Array(b, o, l),
  } as SliceDescriptor<"u8">,

  u16: {
    type: "u16",
    elementSize: 2,
    createView: (b: ArrayBufferLike, o: number, l: number) =>
      new Uint16Array(b, o, l / 2),
  } as SliceDescriptor<"u16">,

  u32: {
    type: "u32",
    elementSize: 4,
    createView: (b: ArrayBufferLike, o: number, l: number) =>
      new Uint32Array(b, o, l / 4),
  } as SliceDescriptor<"u32">,

  i16: {
    type: "i16",
    elementSize: 2,
    createView: (b: ArrayBufferLike, o: number, l: number) =>
      new Int16Array(b, o, l / 2),
  } as SliceDescriptor<"i16">,

  i32: {
    type: "i32",
    elementSize: 4,
    createView: (b: ArrayBufferLike, o: number, l: number) =>
      new Int32Array(b, o, l / 4),
  } as SliceDescriptor<"i32">,

  f32: {
    type: "f32",
    elementSize: 4,
    createView: (b: ArrayBufferLike, o: number, l: number) =>
      new Float32Array(b, o, l / 4),
  } as SliceDescriptor<"f32">,

  vec2: {
    type: "vec2",
    elementSize: 4,
    createView: (b: ArrayBufferLike, o: number, l: number) =>
      new Int16Array(b, o, l / 2),
  } as SliceDescriptor<"vec2">,

  rgb: {
    type: "rgb",
    elementSize: 3,
    createView: (b: ArrayBufferLike, o: number, l: number) =>
      new Uint8Array(b, o, l),
  } as SliceDescriptor<"rgb">,

  raw: {
    type: "raw",
    elementSize: 1,
    createView: (b: ArrayBufferLike, o: number, l: number) =>
      new Uint8Array(b, o, l),
  } as SliceDescriptor<"raw">,
} as const

// Generic metapacket reader
export class MetapacketReader<T extends readonly SliceDescriptor<any>[]> {
  constructor(private descriptors: T) {}

  // Parse a complete metapacket buffer
  parse(buffer: Uint8Array): ExtractSliceTypes<T> {
    const view = new DataView(
      buffer.buffer,
      buffer.byteOffset,
      buffer.byteLength,
    )
    let pos = 0

    // Read metaslice header
    const sliceCount = view.getUint32(pos, true)
    pos += 4

    if (sliceCount !== this.descriptors.length) {
      throw new Error(
        `Expected ${this.descriptors.length} slices, got ${sliceCount}`,
      )
    }

    const result: any[] = []

    // Read each slice
    for (let i = 0; i < sliceCount; i++) {
      const descriptor = this.descriptors[i]

      // Read slice length
      const byteLength = view.getUint32(pos, true)
      pos += 4

      // Create typed view for this slice
      const sliceView = descriptor.createView(
        buffer.buffer,
        buffer.byteOffset + pos,
        byteLength,
      )

      result.push(sliceView)
      pos += byteLength
      // Skip padding to 4-byte boundary (writer pads after each slice)
      const pad = (4 - (byteLength % 4)) % 4
      pos += pad
    }

    return result as ExtractSliceTypes<T>
  }
}

// Type helper to extract tuple of array types from descriptors
type ExtractSliceTypes<T extends readonly SliceDescriptor<any>[]> = {
  [K in keyof T]: T[K] extends SliceDescriptor<infer U>
    ? U extends "u8"
      ? Uint8Array
      : U extends "u16"
      ? Uint16Array
      : U extends "u32"
      ? Uint32Array
      : U extends "i16"
      ? Int16Array
      : U extends "i32"
      ? Int32Array
      : U extends "f32"
      ? Float32Array
      : U extends "vec2"
      ? Int16Array
      : U extends "rgb"
      ? Uint8Array
      : U extends "raw"
      ? Uint8Array
      : never
    : never
}

// Canvas-specific reader
export const CanvasMetapacketReader = new MetapacketReader([
  SliceTypes.vec2, // points
  SliceTypes.rgb, // colors
  SliceTypes.u16, // tags
  SliceTypes.raw, // command data
] as const)

// Usage example:
// const [points, rgbs, tags, data] = CanvasMetapacketReader.parse(frameBuffer)
// points is typed as Int16Array
// rgbs is typed as Uint8Array
// tags is typed as Uint8Array
// data is typed as Uint8Array

// Helper to create vec2 accessor
export function createVec2Accessor(array: Int16Array) {
  return {
    count: array.length / 2,
    get(index: number): { x: number; y: number } {
      return {
        x: array[index * 2],
        y: array[index * 2 + 1],
      }
    },
    array,
  }
}

// Helper to create RGB accessor
export function createRgbAccessor(array: Uint8Array) {
  return {
    count: array.length / 3,
    get(index: number): { r: number; g: number; b: number } {
      return {
        r: array[index * 3],
        g: array[index * 3 + 1],
        b: array[index * 3 + 2],
      }
    },
    array,
  }
}

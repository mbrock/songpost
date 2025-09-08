# Zig→WASM→Canvas Streaming Architecture

## Overview

This system implements a high-performance, data-oriented canvas rendering pipeline that streams drawing commands from Zig/WebAssembly to HTML5 Canvas with minimal overhead. The architecture treats the canvas as a Unix file descriptor, enabling zero-copy data transfer and seamless debugging.

## Core Philosophy

1. **Canvas is a File Descriptor**: Canvas operations are writes to fd 3
2. **Data-Oriented Design**: Commands reference pooled data, not inline values
3. **Zero-Copy Streaming**: Binary data flows directly from WASM memory to Canvas
4. **Metapacket Protocol**: Self-describing binary format with aligned slices

## System Architecture

```
┌─────────────────┐
│   Zig Code      │
│  (spectrum.zig) │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│ CanvasBuffer    │ ◄── Data-oriented command accumulator
│ - Vec2 pool     │     with struct-of-arrays design
│ - RGB pool      │
│ - Commands      │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│ std.fs.File     │ ◄── Canvas modeled as fd 3
│ Writer(fd=3)    │     using Zig 0.15's new Io.Writer
└────────┬────────┘
         │
    ╔════▼════╗
    ║  WASI   ║ ◄── Intercepts fd_write syscalls
    ║ fd_write║
    ╚════╤════╝
         │
         ▼
┌─────────────────┐
│ PacketAccumulator│ ◄── JavaScript generator-based
│ (TypeScript)     │     state machine for packet assembly
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│ MetapacketReader│ ◄── Zero-copy typed array views
│                 │     into WASM memory
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│ Canvas Processor│ ◄── Tight loop executing commands
│ (TypeScript)    │     against CanvasRenderingContext2D
└────────┬────────┘
         │
         ▼
    ╔════▼════╗
    ║ Canvas  ║
    ║  WebGL  ║
    ╚═════════╝
```

## Data-Oriented Command Buffer

### Pool-Based Architecture

Instead of storing command parameters inline, we use indexed pools:

```zig
pub const CanvasBuffer = struct {
    // Data pools - append-only arrays
    points: std.ArrayList(Vec2),   // All 2D points
    rgbs: std.ArrayList(Rgb),      // All RGB colors
    
    // Commands reference pool indices
    commands: std.MultiArrayList(Command),
}

pub const Command = union(enum) {
    fill_rect: struct {
        p1: u16,  // Index into points pool
        p2: u16,  // Index into points pool
    },
    set_fill_style: struct {
        rgb: u16,   // Index into RGB pool
        alpha: f16, // Immediate value for small data
    },
    // ...
}
```

### Benefits
- **Memory efficiency**: Points and colors are deduplicated
- **Cache locality**: Homogeneous data in contiguous arrays
- **Predictable layout**: Fixed-size commands (8 bytes each)

## Metapacket Protocol

Self-describing binary format for streaming slices:

```
┌──────────────┐
│ Slice Count  │ 4 bytes (u32)
├──────────────┤
│ Slice 1 Len  │ 4 bytes (u32) 
├──────────────┤
│ Slice 1 Data │ N bytes + padding to 4-byte boundary
├──────────────┤
│ Slice 2 Len  │ 4 bytes (u32)
├──────────────┤
│ Slice 2 Data │ N bytes + padding to 4-byte boundary
├──────────────┤
│     ...      │
└──────────────┘
```

### Implementation

```zig
// Generic metapacket writer
pub fn writeMetapacket(writer: *std.Io.Writer, slices: anytype) !void {
    // Write number of slices
    try writer.writeInt(u32, fields.len, .little);
    
    // Write each slice with length prefix
    inline for (fields) |field| {
        const slice = @field(slices, field.name);
        const byte_len = slice.len * @sizeOf(ElemType);
        
        try writer.writeInt(u32, @intCast(byte_len), .little);
        try writer.writeSliceEndian(ElemType, slice, .little);
        
        // Pad to 4-byte alignment
        const padding = (4 - (byte_len % 4)) % 4;
        if (padding > 0) {
            const pad_bytes = [_]u8{0} ** 4;
            try writer.writeAll(pad_bytes[0..padding]);
        }
    }
}
```

## Canvas as File Descriptor

### The Unix Philosophy Applied

```zig
const CANVAS_FD = 3;  // stdout=1, stderr=2, canvas=3!

// Canvas is literally a file
canvas_file = std.fs.File{ .handle = CANVAS_FD };
canvas_writer = canvas_file.writer(&buffer);

// Drawing is just writing
try canvas_writer.writeStruct(command, .little);
```

### WASI Integration

```typescript
// In wasi.ts
fd_write(fd: number, iovs: number, iovsLen: number, nwritten: number): number {
    if (fd === CANVAS_FILENO) {  // fd 3
        // Route to canvas processor
        this.canvasProcessor(buffer, length)
        return 0
    }
    // ... handle stdout/stderr
}
```

### Native Debugging

When compiled natively, canvas commands write to actual fd 3:

```bash
# Record canvas commands
./spectrum 3>canvas_commands.bin

# Inspect the binary protocol
xxd canvas_commands.bin | head -20

# Replay recorded session
cat canvas_commands.bin | ./canvas_viewer

# Stream over network
./spectrum 3>&1 >/dev/null | nc remote 9999
```

## JavaScript Processing Pipeline

### 1. Packet Accumulator (Generator-Based State Machine)

```typescript
export class PacketAccumulator {
    *process(chunk: Uint8Array) {
        // Accumulate chunks until we have a complete packet
        while (this.buffer.length >= this.expectedLength) {
            if (this.state === 'HEADER') {
                // Read metapacket header
                this.sliceCount = view.getUint32(0, true)
                this.state = 'SLICES'
            } else {
                // Extract complete slice
                yield {
                    type: 'slice',
                    index: this.currentSlice,
                    data: sliceData
                }
            }
        }
    }
}
```

### 2. Zero-Copy Typed Array Views

```typescript
// Create typed array views directly into WASM memory
const points = new Int16Array(
    memory.buffer,
    pointsOffset,
    pointsLength / 2  // 2 bytes per i16
)

const rgbs = new Uint8Array(
    memory.buffer,
    rgbsOffset,
    rgbsLength
)
```

### 3. Command Execution Loop

```typescript
for (let i = 0; i < commandCount; i++) {
    const op = tags[i]
    const data = commandData[i]
    
    switch (op) {
        case CanvasOp.fill_rect: {
            const p1 = points[data.p1 * 2]  // x
            const p2 = points[data.p1 * 2 + 1]  // y
            ctx.fillRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y)
            break
        }
        // ... more commands
    }
}
```

## Debug Support

### Service Worker for Stable WASM URLs

Problem: Blob URLs get invalidated on page refresh, breaking Chrome DWARF debugger.

Solution: Service worker creates stable virtual URLs:

```javascript
// wasm-debug-worker.js
self.addEventListener('fetch', (event) => {
    if (url.pathname === '/debug/spectrum.wasm') {
        // Serve cached WASM with proper headers
        event.respondWith(new Response(wasmBinary, {
            headers: {
                'Content-Type': 'application/wasm',
                'Cache-Control': 'no-cache',
            }
        }))
    }
})
```

### Simple Static Server

Replaced Bun's HMR with dead-simple static serving:

```typescript
// server.ts
serve({
    async fetch(req) {
        // Serve WASM from zig-out/bin with proper MIME type
        // Serve everything else from dist/
        return new Response(file, {
            headers: {
                "Content-Type": getMimeType(pathname),
                "Access-Control-Allow-Origin": "*",  // CORS for debugging
            }
        })
    }
})
```

## Current Status

### Working
- ✅ Complete Zig→WASM→Canvas pipeline
- ✅ WASI fd_write interception
- ✅ Metapacket serialization/deserialization
- ✅ Data-oriented command buffers
- ✅ Chrome DWARF debugging support
- ✅ Native binary output for debugging

### In Progress
- ⚠️ Coordinate system (i16/u16 conversion needs fixing)
- ⚠️ Floating point to fixed point scaling
- 🔧 Performance profiling and optimization

## Performance Characteristics

- **FFI Overhead**: Reduced from O(commands) to O(1) per frame
- **Memory Allocation**: Zero allocations in hot path
- **Data Transfer**: Direct memory mapping, no serialization
- **Command Size**: Fixed 8 bytes per command
- **Alignment**: 4-byte aligned for efficient access

## Building and Running

```bash
# Build WASM module
zig build

# Start server (no HMR bullshit)
bun run serve

# Debug with native output
zig build-exe spectrum.zig
./spectrum 3>canvas.bin
xxd canvas.bin | head -50
```

## Future Directions

1. **WebGPU Backend**: Replace Canvas2D with compute shaders
2. **Command Compression**: Delta encoding for point coordinates
3. **Multi-Canvas**: Multiple fd numbers for layered rendering
4. **Record/Replay**: Built-in session recording using fd redirect

## Philosophical Victory

This architecture proves that web graphics APIs can follow Unix philosophy:
- Everything is a file (even Canvas)
- Do one thing well (render command streams)
- Compose with pipes (canvas output is pipeable)
- Text/binary streams as universal interface

The canvas is no longer special. It's just another file descriptor.
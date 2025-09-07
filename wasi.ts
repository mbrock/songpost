const WASI_ESUCCESS = 0
const WASI_STDOUT_FILENO = 1
const WASI_STDERR_FILENO = 2
const CANVAS_FILENO = 3 // Canvas is just fd 3!

const CLOCK = {
  REALTIME: 0,
  MONOTONIC: 1,
  PROCESS_CPUTIME_ID: 2,
  THREAD_CPUTIME_ID: 3,
}

export default class WASI {
  memory: WebAssembly.Memory | null = null
  buffers: Record<number, Uint8Array[]>
  canvasProcessor: ((buffer: ArrayBuffer, length: number) => void) | null =
    null

  constructor() {
    this.buffers = {
      [WASI_STDOUT_FILENO]: [],
      [WASI_STDERR_FILENO]: [],
      [CANVAS_FILENO]: [],
    }
  }

  setCanvasProcessor(
    processor: (buffer: ArrayBuffer, length: number) => void,
  ) {
    this.canvasProcessor = processor
  }

  setMemory(memory: WebAssembly.Memory) {
    this.memory = memory
  }

  getDataView(): DataView {
    if (!this.memory) {
      throw new Error("Memory not set")
    }
    return new DataView(this.memory.buffer)
  }

  exports() {
    return {
      proc_exit: (code: number) => {
        if (code !== 0) {
          console.warn(`[WASI] Process exit with code ${code}`)
        }
      },

      fd_prestat_get: () => {
        return 8 // EBADF - bad file descriptor
      },

      fd_prestat_dir_name: () => {
        return 0
      },

      fd_write: (
        fd: number,
        iovs: number,
        iovsLen: number,
        nwritten: number,
      ) => {
        if (fd !== CANVAS_FILENO)
          console.log("fd_write", fd, iovs, iovsLen, nwritten)
        const view = this.getDataView()
        let written = 0

        const buffers = Array.from({ length: iovsLen }, (_, i) => {
          const ptr = iovs + i * 8
          const buf = view.getUint32(ptr, true)
          const bufLen = view.getUint32(ptr + 4, true)

          return new Uint8Array(this.memory!.buffer, buf, bufLen)
        })

        // Special handling for canvas fd
        if (fd === CANVAS_FILENO) {
          // Canvas writes are frequent, only log in debug mode
          // console.log(`[WASI] Canvas write: ${buffers.reduce((sum, b) => sum + b.length, 0)} bytes`)

          if (this.canvasProcessor) {
            // Combine all buffers into one
            const totalLength = buffers.reduce((sum, b) => sum + b.length, 0)
            const combined = new Uint8Array(totalLength)
            let offset = 0
            for (const buf of buffers) {
              combined.set(buf, offset)
              offset += buf.length
            }

            // Send to canvas processor
            this.canvasProcessor(combined.buffer, totalLength)
          } else {
            console.warn("[WASI] Canvas write but no processor set!")
          }

          // Update written count
          written = buffers.reduce((sum, b) => sum + b.length, 0)
          view.setUint32(nwritten, written, true)
          return WASI_ESUCCESS
        }

        // Normal stdout/stderr handling
        for (const iov of buffers) {
          const newline = 10 // '\n'
          let lastIndex = 0

          // Look for newlines and flush complete lines
          for (let i = 0; i < iov.length; i++) {
            if (iov[i] === newline) {
              // Found a newline, flush the buffered content plus this line
              const lineBytes: Uint8Array[] = [
                ...this.buffers[fd],
                iov.slice(lastIndex, i),
              ]

              // Combine all buffers and decode
              let totalLength = 0
              for (const buf of lineBytes) {
                totalLength += buf.length
              }

              const combined = new Uint8Array(totalLength)
              let offset = 0
              for (const buf of lineBytes) {
                combined.set(buf, offset)
                offset += buf.length
              }

              const line = new TextDecoder().decode(combined)

              // Output based on file descriptor
              if (fd === WASI_STDOUT_FILENO) {
                console.log(line)
              } else if (fd === WASI_STDERR_FILENO) {
                console.error("[Zig]", line)
              }

              // Clear the buffer for this fd
              this.buffers[fd] = []
              lastIndex = i + 1
            }
          }

          // Buffer any remaining bytes that don't end in newline
          if (lastIndex < iov.length) {
            this.buffers[fd].push(iov.slice(lastIndex))
          }

          written += iov.byteLength
        }

        view.setUint32(nwritten, written, true)
        return WASI_ESUCCESS
      },

      fd_close: () => {
        return 0
      },

      fd_read: () => {
        return 0
      },

      fd_pwrite: (
        fd: number,
        iovs: number,
        iovsLen: number,
        offset: bigint,
        nwritten: number,
      ) => {
        if (fd !== CANVAS_FILENO)
          console.log("fd_pwrite", fd, iovs, iovsLen, offset, nwritten)
        // For other fds, we don't support positional writes
        if (
          fd === CANVAS_FILENO ||
          fd === WASI_STDOUT_FILENO ||
          fd === WASI_STDERR_FILENO
        ) {
          // Just use regular write for canvas - we always append
          return this.exports().fd_write(fd, iovs, iovsLen, nwritten)
        }
        // Not implemented for other fds
        return 8 // EBADF
      },

      fd_seek: () => {
        return 0
      },

      fd_fdstat_get: () => {
        return 0
      },

      fd_fdstat_set_flags: () => {
        return 0
      },

      path_open: () => {
        return 8 // EBADF
      },

      path_rename: () => {
        return 0
      },

      path_create_directory: () => {
        return 0
      },

      path_remove_directory: () => {
        return 0
      },

      path_unlink_file: () => {
        return 0
      },

      path_filestat_get: () => {
        return 0
      },

      fd_filestat_get: () => {
        return 0
      },

      random_get: (buf_ptr: number, buf_len: number) => {
        const buffer = new Uint8Array(this.memory!.buffer, buf_ptr, buf_len)
        crypto.getRandomValues(buffer)
        return 0
      },

      clock_time_get: (
        clock_id: number,
        precision: bigint,
        timestamp_out: number,
      ) => {
        const view = this.getDataView()

        switch (clock_id) {
          case CLOCK.REALTIME:
          case CLOCK.MONOTONIC: {
            const t = BigInt(Date.now()) * BigInt(1e6) // Convert ms to ns
            view.setBigUint64(timestamp_out, t, true)
            break
          }

          case CLOCK.PROCESS_CPUTIME_ID:
          case CLOCK.THREAD_CPUTIME_ID: {
            // Use performance.now() for CPU time
            const t = BigInt(Math.floor(performance.now() * 1e6))
            view.setBigUint64(timestamp_out, t, true)
            break
          }

          default:
            console.warn(`[WASI] Unhandled clock type: ${clock_id}`)
            return 1
        }

        return 0
      },

      environ_sizes_get: () => {
        return 0
      },

      environ_get: () => {
        return 0
      },

      args_sizes_get: () => {
        return 0
      },

      args_get: () => {
        return 0
      },
    }
  }
}

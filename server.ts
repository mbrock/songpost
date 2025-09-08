import { serve } from "bun"
import { join } from "path"

const PORT = 3000
const PUBLIC_DIR = "./dist"
const WASM_DIR = "./zig-out/bin"

// MIME types that actually matter
const MIME_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".ts": "application/typescript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogg": "audio/ogg",
  ".txt": "text/plain",
  ".pdf": "application/pdf",
  ".zip": "application/zip",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
}

function getMimeType(path: string): string {
  const ext = path.substring(path.lastIndexOf("."))
  return MIME_TYPES[ext] || "application/octet-stream"
}

console.log(`Server: http://localhost:${PORT} (dist: ${PUBLIC_DIR})`)

serve({
  port: PORT,
  development: true,

  async fetch(req) {
    const url = new URL(req.url)
    if (req.method === "POST" && url.pathname === "/capture") {
      try {
        const body = await req.text()
        await Bun.write("capture.ndjson", body + "\n", { append: true })
        return new Response("ok")
      } catch (e) {
        return new Response("err", { status: 500 })
      }
    }
    let pathname = url.pathname

    // Serve index.html for root
    if (pathname === "/") {
      pathname = "/index.html"
    }

    // Clean up the path
    pathname = pathname.replace(/\/+/g, "/")

    // Security: don't allow parent directory access
    if (pathname.includes("..")) {
      return new Response("Nice try", { status: 403 })
    }

    // Build the file path - serve WASM from zig-out/bin, everything else from dist
    const isWasm = pathname.endsWith(".wasm")
    const baseDir = isWasm ? WASM_DIR : PUBLIC_DIR
    const filePath = join(baseDir, pathname)

    try {
      const file = Bun.file(filePath)

      // Check if file exists
      if (!(await file.exists())) {
        // Try with .html extension for clean URLs
        const htmlPath = filePath + ".html"
        const htmlFile = Bun.file(htmlPath)
        if (await htmlFile.exists()) {
          return new Response(htmlFile, {
            headers: {
              "Content-Type": "text/html",
              "Cache-Control": "no-cache",
            },
          })
        }

        // File not found
        // optional 404 logging removed for dev smoothness
        return new Response(`404: ${pathname} not found`, {
          status: 404,
          headers: { "Content-Type": "text/plain" },
        })
      }

      // Get the proper MIME type
      const mimeType = getMimeType(pathname)

      // Log WASM requests for debugging
      // no per-request logging

      // Serve the file with proper headers
      return new Response(file, {
        headers: {
          "Content-Type": mimeType,
          // No cache for development
          "Cache-Control": "no-cache",
          // CORS headers for WASM debugging
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          // Important for WASM
          "X-Content-Type-Options": "nosniff",
        },
      })
    } catch (error) {
      console.error(`Error serving ${pathname}:`, error)
      return new Response(`Server error: ${error}`, {
        status: 500,
        headers: { "Content-Type": "text/plain" },
      })
    }
  },

  error(error) {
    console.error("Server error:", error)
    return new Response(`Server error: ${error}`, {
      status: 500,
      headers: { "Content-Type": "text/plain" },
    })
  },
})

console.log("Server ready. Ctrl+C to stop.")

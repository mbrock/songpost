// Service worker for stable WASM debugging URLs
// This solves the problem of blob URLs getting invalidated on refresh

const CACHE_NAME = 'wasm-debug-v1';
const DEBUG_WASM_PATH = '/debug/spectrum.wasm';

// Store the WASM binary in memory for the lifetime of the service worker
let wasmBinary = null;

self.addEventListener('install', (event) => {
  console.log('[Service Worker] Installing...');
  // Skip waiting to activate immediately
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  console.log('[Service Worker] Activating...');
  // Take control of all clients immediately
  event.waitUntil(clients.claim());
});

// Intercept fetch requests
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Handle requests for our virtual debug WASM path
  if (url.pathname === DEBUG_WASM_PATH) {
    event.respondWith(handleDebugWasmRequest());
    return;
  }

  // Intercept the original base64 WASM file request to cache it
  if (url.pathname.includes('spectrum.wasm.base64')) {
    event.respondWith(
      fetch(event.request).then(response => {
        // Clone the response to read it
        const cloned = response.clone();

        // Cache the base64 data and convert to binary
        cloned.text().then(base64 => {
          // Convert base64 to binary
          const binaryString = atob(base64);
          const bytes = new Uint8Array(binaryString.length);
          for (let i = 0; i < binaryString.length; i++) {
            bytes[i] = binaryString.charCodeAt(i);
          }
          wasmBinary = bytes;
          console.log('[Service Worker] Cached WASM binary:', bytes.length, 'bytes');
        });

        return response;
      })
    );
    return;
  }
});

// Handle requests for the debug WASM file
async function handleDebugWasmRequest() {
  if (!wasmBinary) {
    // Try to fetch and cache the base64 file first
    try {
      const response = await fetch('/zig-out/bin/spectrum.wasm.base64');
      const base64 = await response.text();

      // Convert base64 to binary
      const binaryString = atob(base64);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      wasmBinary = bytes;
      console.log('[Service Worker] Loaded and cached WASM binary:', bytes.length, 'bytes');
    } catch (error) {
      console.error('[Service Worker] Failed to load WASM:', error);
      return new Response('WASM not available', { status: 404 });
    }
  }

  // Serve the WASM binary with proper headers for debugging
  return new Response(wasmBinary, {
    status: 200,
    headers: {
      'Content-Type': 'application/wasm',
      'Cache-Control': 'no-cache', // Always check with service worker
      'X-Content-Type-Options': 'nosniff',
      // Important: these headers help with debugging
      'SourceMap': '/debug/spectrum.wasm.map', // If you have source maps
      'Access-Control-Allow-Origin': '*', // For CORS if needed
    }
  });
}

// Listen for messages from the main thread
self.addEventListener('message', (event) => {
  if (event.data.type === 'UPDATE_WASM') {
    // Allow updating the cached WASM from the main thread
    if (event.data.binary) {
      wasmBinary = new Uint8Array(event.data.binary);
      console.log('[Service Worker] Updated WASM binary:', wasmBinary.length, 'bytes');
    } else if (event.data.base64) {
      // Convert base64 to binary
      const binaryString = atob(event.data.base64);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      wasmBinary = bytes;
      console.log('[Service Worker] Updated WASM from base64:', bytes.length, 'bytes');
    }
  } else if (event.data.type === 'CLEAR_CACHE') {
    wasmBinary = null;
    console.log('[Service Worker] Cleared WASM cache');
  }
});

console.log('[Service Worker] Loaded and ready');

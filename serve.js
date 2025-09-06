// Bun static file server with proper CORS headers

Bun.serve({
  port: 4321,
  
  async fetch(req) {
    const url = new URL(req.url);
    let path = url.pathname;
    
    // Default to index2.html
    if (path === '/') path = '/index2.html';
    
    // Serve static files
    const file = Bun.file(`.${path}`);
    
    if (await file.exists()) {
      // Add CORS headers for Element Capture API
      return new Response(file, {
        headers: {
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cross-Origin-Opener-Policy': 'same-origin',
        }
      });
    }
    
    return new Response('Not found', { status: 404 });
  },
});

console.log('🚀 Server running at http://localhost:4321');
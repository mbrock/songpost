# Song Post - Lyrics Sync Visualizer

A web-based lyrics synchronizer with spectrum visualization and video recording capabilities.

## Features

- Real-time lyrics display synchronized with audio
- Animated spectrum visualization
- Client-side video recording using Element Capture API
- Departure Mono font styling
- Export as WebM video

## Setup

1. Start the dev server:
```bash
# Using Bun (simplest - automatic bundling & serving)
bun index2.html

# Or with custom server scripts:
bun serve.js    # Bun server with CORS headers
python3 serve.py # Python alternative
```

2. Bun will automatically open the browser, or visit the URL it shows

## Usage

1. Click Play to start the audio and see synchronized lyrics
2. Click "Start Recording" to capture the visualization
3. The browser will ask to share your screen - select "Current Tab"
4. Click "Stop Recording" when done
5. Video will auto-download as WebM

## Browser Requirements

- Chrome 104+ or Edge 104+ (for Element Capture API)
- Requires HTTPS or localhost for screen capture

## Files

- `index2.html` / `index2.js` - Pure vanilla JS version (no dependencies)
- `index.html` / `index.js` - Preact version
- `not-my-fault.mp3` - Audio file
- `transcription.json` - Word-level timing data
- `serve.js` - Bun server
- `serve.py` - Python server (alternative)
// Modern vanilla JS lyrics visualizer with no dependencies
import transcriptionData from './transcription.json';

const state = {
  transcription: null,
  isPlaying: false,
  isRecording: false,
  audioContext: null,
  analyser: null,
  mediaRecorder: null,
  recordedChunks: [],
  animationId: null,
  lyricsAnimationId: null,
  lastScrollIndex: -1,
  isSeeking: false
};

// DOM elements (initialized after DOMContentLoaded)
let els = {};

// Preprocess transcription
function preprocessTranscription() {
  const data = transcriptionData;
  
  const words = data.words || [];
  const processed = [];
  
  for (let i = 0; i < words.length; i++) {
    const word = { ...words[i] };
    
    // Fix zero-duration words
    if (word.end <= word.start) {
      const nextGap = i < words.length - 1 ? words[i + 1].start - word.start : 0.3;
      word.end = word.start + Math.min(nextGap * 0.8, 0.3);
    }
    
    word.duration = word.end - word.start;
    word.center = (word.start + word.end) / 2;
    word.type = 'word';
    
    // Insert pauses/breaks
    if (i > 0) {
      const gap = word.start - words[i - 1].end;
      if (gap > 2.0) {
        processed.push({ type: 'break', duration: gap });
      } else if (gap > 0.8) {
        processed.push({ type: 'pause', duration: gap });
      }
    }
    
    processed.push(word);
  }
  
  state.transcription = { ...data, words: processed };
  renderLyrics();
}

// Render lyrics to DOM
function renderLyrics() {
  if (!state.transcription) return;
  
  els.lyrics.innerHTML = '';
  
  state.transcription.words.forEach((item, i) => {
    if (item.type === 'break') {
      const br = document.createElement('div');
      br.style.height = '30px';
      els.lyrics.appendChild(br);
    } else if (item.type === 'pause') {
      const pause = document.createElement('span');
      pause.textContent = '•';
      pause.style.opacity = '0.3';
      pause.style.display = 'inline-block';
      pause.style.width = '40px';
      els.lyrics.appendChild(pause);
    } else {
      const word = document.createElement('span');
      word.className = 'word';
      word.textContent = item.word;
      word.title = `Jump to ${Math.floor(item.start)}s`;
      word.dataset.start = item.start;
      word.dataset.index = i;
      
      word.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        
        // Stop current animation to prevent conflicts
        if (state.lyricsAnimationId) {
          cancelAnimationFrame(state.lyricsAnimationId);
          state.lyricsAnimationId = null;
        }
        
        // Set seeking flag before changing time
        state.isSeeking = true;
        
        // Perform the seek
        els.audio.currentTime = parseFloat(item.start);
        
        // Force immediate update
        animateLyrics();
        
        // Clear seeking flag and restart animation if playing
        setTimeout(() => {
          state.isSeeking = false;
          if (state.isPlaying && !state.lyricsAnimationId) {
            animateLyrics();
          }
        }, 200);
      });
      
      els.lyrics.appendChild(word);
    }
  });
}

// Smooth lyrics animation
function animateLyrics() {
  if (!els.audio || !state.transcription || state.isSeeking) return;
  
  const time = els.audio.currentTime;
  const words = els.lyrics.querySelectorAll('.word');
  const items = state.transcription.words;
  
  // Update each word's style
  let wordIndex = 0;
  items.forEach((item, i) => {
    if (item.type !== 'word') return;
    
    const element = words[wordIndex++];
    if (!element) return;
    
    // Smooth gaussian intensity
    const distance = (time - item.center) / (item.duration + 0.5);
    const intensity = Math.exp(-distance * distance * 2);
    const pastFade = time > item.end ? Math.exp(-(time - item.end) * 0.5) : 1;
    const final = intensity * pastFade;
    
    // Apply styles
    element.style.opacity = 0.3 + final * 0.7;
    const glow = final * 30;
    const cyan = final;
    const gray = 1 - pastFade;
    
    const r = Math.floor(180 + 75 * (1 - cyan) * (1 - gray * 0.5));
    const g = Math.floor(180 + 75 * (1 - gray * 0.5));
    const b = Math.floor(180 + 75 * (1 - gray * 0.5) + cyan * 75);
    
    element.style.color = `rgb(${r}, ${g}, ${b})`;
    element.style.textShadow = `0 0 ${glow}px rgba(0, 255, 255, ${final * 0.6}), 2px 2px 4px rgba(0, 0, 0, ${0.5 + final * 0.3})`;
  });
  
  // Auto-scroll
  const currentIndex = items.findIndex(item => 
    item.type === 'word' && time >= item.start && time < item.end
  );
  
  if (currentIndex >= 0 && currentIndex !== state.lastScrollIndex) {
    state.lastScrollIndex = currentIndex;
    const element = els.lyrics.children[currentIndex];
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
  
  if (state.isPlaying) {
    state.lyricsAnimationId = requestAnimationFrame(animateLyrics);
  }
}

// Spectrum visualization
function drawSpectrum() {
  if (!state.analyser || !els.canvas) return;
  
  const ctx = els.canvas.getContext('2d');
  const bufferLength = state.analyser.frequencyBinCount;
  const dataArray = new Uint8Array(bufferLength);
  
  state.analyser.getByteFrequencyData(dataArray);
  
  // Gradient background
  const gradient = ctx.createLinearGradient(0, els.canvas.height, 0, 0);
  gradient.addColorStop(0, 'rgb(0, 0, 0)');
  gradient.addColorStop(0.5, 'rgb(0, 0, 50)');
  gradient.addColorStop(1, 'rgb(0, 0, 100)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, els.canvas.width, els.canvas.height);
  
  // Draw bars
  const barWidth = (els.canvas.width / bufferLength) * 2.5;
  let x = 0;
  
  for (let i = 0; i < bufferLength; i++) {
    const barHeight = (dataArray[i] / 255) * els.canvas.height * 0.7;
    const hue = (i / bufferLength) * 360;
    const lightness = 50 + (dataArray[i] / 255) * 30;
    
    ctx.fillStyle = `hsl(${hue}, 100%, ${lightness}%)`;
    ctx.fillRect(x, els.canvas.height - barHeight, barWidth, barHeight);
    x += barWidth + 1;
  }
  
  if (state.isPlaying) {
    state.animationId = requestAnimationFrame(drawSpectrum);
  }
}

// Setup audio context
function setupAudio() {
  if (state.audioContext) return;
  
  state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
  state.analyser = state.audioContext.createAnalyser();
  state.analyser.fftSize = 256;
  
  const source = state.audioContext.createMediaElementSource(els.audio);
  source.connect(state.analyser);
  state.analyser.connect(state.audioContext.destination);
}

// Play/pause
function togglePlayback() {
  if (state.isPlaying) {
    els.audio.pause();
  } else {
    if (state.audioContext?.state === 'suspended') {
      state.audioContext.resume();
    }
    els.audio.play();
  }
}

// Auto-record full song
async function autoRecord() {
  if (!els.visualizer) return;
  
  try {
    els.audio.currentTime = 0;
    
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: 'browser' },
      audio: true,
      preferCurrentTab: true
    });
    
    // Try to use Region Capture API
    if (stream.getVideoTracks()[0].cropTo && typeof CropTarget !== 'undefined') {
      const cropTarget = await CropTarget.fromElement(els.visualizer);
      await stream.getVideoTracks()[0].cropTo(cropTarget);
    }
    
    state.mediaRecorder = new MediaRecorder(stream, {
      mimeType: 'video/webm;codecs=vp9,opus'
    });
    
    state.recordedChunks = [];
    
    state.mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        state.recordedChunks.push(event.data);
      }
    };
    
    state.mediaRecorder.onstop = () => {
      const blob = new Blob(state.recordedChunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'lyrics-video.webm';
      a.click();
      URL.revokeObjectURL(url);
      
      stream.getTracks().forEach(track => track.stop());
      updateStatus('Recording saved!');
      setTimeout(() => updateStatus(''), 3000);
    };
    
    // Auto-stop on song end
    els.audio.addEventListener('ended', stopRecording, { once: true });
    
    state.mediaRecorder.start();
    state.isRecording = true;
    updateStatus('Recording full song...');
    els.visualizer.classList.add('recording');
    
    // Start playback
    setTimeout(() => {
      if (state.audioContext?.state === 'suspended') {
        state.audioContext.resume();
      }
      els.audio.play();
    }, 500);
    
  } catch (err) {
    updateStatus('Error: ' + err.message);
  }
}

function stopRecording() {
  if (state.mediaRecorder?.state === 'recording') {
    state.mediaRecorder.stop();
    state.isRecording = false;
    els.visualizer.classList.remove('recording');
  }
}

function updateStatus(message) {
  els.status.textContent = message;
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', async () => {
  // Cache DOM elements
  els = {
    audio: document.getElementById('audio') || document.createElement('audio'),
    canvas: document.getElementById('spectrum-canvas') || document.createElement('canvas'),
    lyrics: document.getElementById('lyrics-display') || document.createElement('div'),
    visualizer: document.getElementById('visualizer') || document.createElement('div'),
    playBtn: document.getElementById('play-btn'),
    recordBtn: document.getElementById('record-btn'),
    autoRecordBtn: document.getElementById('auto-record-btn'),
    status: document.getElementById('status') || document.createElement('span')
  };
  
  // Setup audio element if not in HTML
  if (!els.audio.id) {
    els.audio.id = 'audio';
    els.audio.src = './not-my-fault.mp3';
    els.audio.controls = true;
  }
  
  // Setup canvas if not in HTML
  if (!els.canvas.id) {
    els.canvas.id = 'spectrum-canvas';
    els.canvas.width = 1280;
    els.canvas.height = 720;
  }
  
  // Build UI if not present
  if (!document.getElementById('app')) {
    const app = document.createElement('div');
    app.id = 'app';
    
    els.visualizer.id = 'visualizer';
    els.visualizer.appendChild(els.canvas);
    els.lyrics.id = 'lyrics-display';
    els.visualizer.appendChild(els.lyrics);
    
    const controls = document.createElement('div');
    controls.className = 'controls';
    controls.appendChild(els.audio);
    
    const buttons = ['Play/Pause', 'Record', '🎬 Auto Record Full Song'].map((text, i) => {
      const btn = document.createElement('button');
      btn.textContent = text;
      btn.id = ['play-btn', 'record-btn', 'auto-record-btn'][i];
      controls.appendChild(btn);
      return btn;
    });
    
    [els.playBtn, els.recordBtn, els.autoRecordBtn] = buttons;
    
    controls.appendChild(els.status);
    
    app.appendChild(els.visualizer);
    app.appendChild(controls);
    document.body.appendChild(app);
  }
  
  // Preprocess transcription
  preprocessTranscription();
  
  // Setup audio
  setupAudio();
  
  // Event listeners
  els.audio.addEventListener('play', () => {
    state.isPlaying = true;
    animateLyrics();
    drawSpectrum();
  });
  
  els.audio.addEventListener('pause', () => {
    state.isPlaying = false;
    if (state.animationId) cancelAnimationFrame(state.animationId);
    if (state.lyricsAnimationId) cancelAnimationFrame(state.lyricsAnimationId);
  });
  
  els.audio.addEventListener('seeking', () => state.isSeeking = true);
  
  els.audio.addEventListener('seeked', () => {
    state.lastScrollIndex = -1;
    
    // Update display immediately after seek
    const time = els.audio.currentTime;
    const words = els.lyrics.querySelectorAll('.word');
    const items = state.transcription.words;
    
    // Force update all word styles
    let wordIndex = 0;
    items.forEach((item, i) => {
      if (item.type !== 'word') return;
      const element = words[wordIndex++];
      if (!element) return;
      
      const distance = (time - item.center) / (item.duration + 0.5);
      const intensity = Math.exp(-distance * distance * 2);
      const pastFade = time > item.end ? Math.exp(-(time - item.end) * 0.5) : 1;
      const final = intensity * pastFade;
      
      element.style.opacity = 0.3 + final * 0.7;
      const glow = final * 30;
      const cyan = final;
      const gray = 1 - pastFade;
      
      const r = Math.floor(180 + 75 * (1 - cyan) * (1 - gray * 0.5));
      const g = Math.floor(180 + 75 * (1 - gray * 0.5));
      const b = Math.floor(180 + 75 * (1 - gray * 0.5) + cyan * 75);
      
      element.style.color = `rgb(${r}, ${g}, ${b})`;
      element.style.textShadow = `0 0 ${glow}px rgba(0, 255, 255, ${final * 0.6}), 2px 2px 4px rgba(0, 0, 0, ${0.5 + final * 0.3})`;
    });
    
    // Clear seeking flag
    setTimeout(() => {
      state.isSeeking = false;
      // Restart animation if playing
      if (state.isPlaying && !state.lyricsAnimationId) {
        animateLyrics();
      }
    }, 100);
  });
  
  els.audio.addEventListener('timeupdate', () => {
    if (!state.isPlaying && !state.isSeeking) {
      animateLyrics();
    }
  });
  
  // Button handlers
  els.playBtn?.addEventListener('click', togglePlayback);
  els.recordBtn?.addEventListener('click', state.isRecording ? stopRecording : autoRecord);
  els.autoRecordBtn?.addEventListener('click', autoRecord);
});
class CustomAudioPlayer extends HTMLElement {
  constructor() {
    super()
    this.audio = null
    this.isPlaying = false
    this.animationFrameId = null
  }

  connectedCallback() {
    this.innerHTML = `
      <button class="play-btn">
        <svg class="play-icon" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
          <path d="M8 5v14l11-7z"/>
        </svg>
        <svg class="pause-icon" width="24" height="24" viewBox="0 0 24 24" fill="currentColor" style="display: none;">
          <path d="M6 4h4v16H6V4zm8 0h4v16h-4V4z"/>
        </svg>
      </button>
      <style>
        .play-btn {
          background: rgba(255, 255, 255, 0.1);
          border: none;
          border-radius: 50%;
          width: 48px;
          height: 48px;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          color: white;
          transition: all 0.2s ease;
        }

        .play-btn:hover {
          background: rgba(255, 255, 255, 0.2);
          transform: scale(1.05);
        }

        custom-audio-player.playing .play-icon {
          display: none;
        }

        custom-audio-player.playing .pause-icon {
          display: block;
        }
      </style>
    `

    this.setupEventListeners()
  }

  setAudioElement(audioElement) {
    this.audio = audioElement
    this.audio.addEventListener("play", () => this.onPlay())
    this.audio.addEventListener("pause", () => this.onPause())
    this.audio.addEventListener("ended", () => this.onPause())
  }

  setupEventListeners() {
    const playBtn = this.querySelector(".play-btn")
    playBtn.addEventListener("click", () => this.togglePlayPause())
  }

  togglePlayPause() {
    if (!this.audio) return

    if (this.audio.paused) {
      this.audio.play()
    } else {
      this.audio.pause()
    }
  }

  onPlay() {
    this.isPlaying = true
    this.classList.add("playing")
    this.startProgressAnimation()
  }

  onPause() {
    this.isPlaying = false
    this.classList.remove("playing")
    this.stopProgressAnimation()
  }

  startProgressAnimation() {
    // No progress animation needed for simple button
  }

  stopProgressAnimation() {
    // No progress animation needed for simple button
  }
}

customElements.define("custom-audio-player", CustomAudioPlayer)

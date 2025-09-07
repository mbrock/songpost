import transcriptionText from "./transcription-simple.txt"
import audioFile from "./not-my-fault.mp3"
import { initSpectrumWasm } from "./spectrum-wasm"

function waitForContentLoad(): Promise<void> {
  return new Promise((resolve) => {
    if (document.readyState === "complete") {
      resolve()
    } else {
      window.addEventListener("DOMContentLoaded", () => resolve())
    }
  })
}

await waitForContentLoad()

function widget<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  within: HTMLElement | Document = document,
): HTMLElementTagNameMap[K] {
  return within.getElementsByTagName(tag)[0]
}

const audio = widget("audio")
const canvas = widget("canvas")

const visualizer = widget("figure")
const recordButton = widget("button", widget("menu"))

visualizer.addEventListener("click", () => {
  if (audio.paused) {
    audio.play()
  } else {
    audio.pause()
  }
})

const audioResponse = await fetch(audioFile, { mode: "cors" })
const audioBlob = await audioResponse.blob()
const audioUrl = URL.createObjectURL(audioBlob)

audio.src = audioUrl

const audioContext = new window.AudioContext()
const analyser = audioContext.createAnalyser()
analyser.fftSize = 1024

const source = audioContext.createMediaElementSource(audio)
source.connect(analyser)
analyser.connect(audioContext.destination)

// Create the arc-based spectrum visualizer
const { wasm: spectrumVisualizer, canvasRef } = await initSpectrumWasm(
  canvas,
  analyser,
)

// Animation loop for spectrum
let isAnimating = false

audio.onplaying = async () => {
  await audioContext.resume()
}

audio.onpause = () => {
  // Stop spectrum animation
  isAnimating = false
}

audio.onseeked = () => {
  animateLyrics(audio.currentTime)
}

audio.onerror = () => {
  alert("Error loading audio")
}

// Parse the simple transcription format
const lines = transcriptionText.trim().split("\n")
let ws: string[] = []
let t0: number[] = []
let t1: number[] = []

for (const line of lines) {
  const [time, ...wordParts] = line.split(" ")
  const word = wordParts.join(" ")
  ws.push(word)
  t0.push(parseFloat(time))
  t1.push(parseFloat(time) + 1)
}

let n = ws.length

t0.push(t1[n - 1])
t1.push(Infinity)

for (let i = 0; i < n; i++) {
  t1[i] = t0[i + 1]
}

// Insert pause markers for gaps
for (let i = 1; i < ws.length - 1; i++) {
  const sincePreviousStart = t0[i] - t0[i - 1]
  if (sincePreviousStart > 2) {
    ws.splice(i, 0, "\n")
    t0.splice(i, 0, t0[i] + 0.1)
    t1.splice(i, 0, t1[i] + 0.1)
  }
}

const wordtags: HTMLElement[] = []
const lyrics = document.createElement("figcaption")
for (const [i, word] of ws.entries()) {
  if (word == "\n") {
    const tag = linebreak()
    wordtags.push(tag)
    lyrics.appendChild(tag)
  } else {
    const tag = wordspan(word)
    wordtags.push(lyrics.appendChild(tag))

    if (word.endsWith(",")) {
      tag.insertAdjacentElement("afterend", linebreak())
    }
  }
}

widget("figcaption").replaceWith(lyrics)

animateLyrics(-Infinity)

function wordspan(word: string) {
  const tag = document.createElement("span")
  tag.textContent = word
  return tag
}

function linebreak() {
  const tag = document.createElement("div")
  tag.style.flexBasis = "100%"
  tag.style.height = "0"
  return tag
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })
}

function nextEventFrom<K extends keyof HTMLElementEventMap>(
  element: HTMLElement,
  eventName: K,
): Promise<HTMLElementEventMap[K]> {
  return new Promise((resolve) => {
    element.addEventListener(eventName, (event) => resolve(event), {
      once: true,
    })
  })
}

async function animate(): Promise<void> {
  while (true) {
    await nextEventFrom(audio, "playing")
    while (!audio.paused && !audio.ended) {
      await nextAnimationFrame()
      spectrumVisualizer.draw(analyser, canvasRef)
      animateLyrics(audio.currentTime)
    }
  }
}

animate()

function animateLyrics(t: number): void {
  let i = 0
  while (i < ws.length) {
    const start = t0[i],
      end = start + 1,
      duration = end - start,
      center = start + duration / 2

    const distance = start - t,
      intensity = Math.exp(-distance * distance * 2),
      pastFade = t > end ? Math.exp(-(t - end) * 0.5) : 1,
      final = intensity * pastFade

    wordtags[i].style.opacity = String(final * 0.7)

    if (distance <= 0) {
      wordtags[i].scrollIntoView({ behavior: "smooth", block: "center" })
    }

    i++
  }
}

// Handle canvas resize
window.addEventListener("resize", () => {
  canvas.width = canvas.clientWidth
  canvas.height = canvas.clientHeight
  spectrumVisualizer.resize(canvas.width, canvas.height)
})

const ctx = canvas.getContext("2d")!

recordButton.onclick = async () => {
  try {
    audio.currentTime = 0

    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: "browser" } as any,
      audio: true,
      preferCurrentTab: true,
    } as DisplayMediaStreamOptions)

    const videoTrack = stream.getVideoTracks()[0]
    if (videoTrack.cropTo) {
      const cropTarget = await CropTarget.fromElement(visualizer)
      await videoTrack.cropTo(cropTarget)
    }

    const mediaRecorder = new MediaRecorder(stream, {
      mimeType: "video/webm",
    })

    const recordedChunks: Blob[] = []

    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        recordedChunks.push(event.data)
      }
    }

    mediaRecorder.onstop = () => {
      const blob = new Blob(recordedChunks, { type: "video/webm" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = "lyrics-video.webm"
      a.click()
      stream.getTracks().forEach((track) => track.stop())
    }

    mediaRecorder.start()

    updateStatus("Recording full song...")
    visualizer.classList.add("recording")

    if (audioContext.state === "suspended") {
      audioContext.resume()
    }

    audio.addEventListener("ended", () => {
      mediaRecorder.stop()
    })

    audio.play()
  } catch (err) {
    updateStatus("Error: " + (err as Error).message)
  }
}

function updateStatus(message: string): void {
  console.info(message)
}

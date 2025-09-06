import transcriptionData from "./transcription.json"
import audioFile from "./not-my-fault.mp3"

interface Word {
  word: string
  start: number
  end: number
  duration?: number
  center?: number
  type?: "word"
}

interface ProcessedItem {
  type: "word" | "pause" | "break"
  duration?: number
  word?: string
  start?: number
  end?: number
  center?: number
}

interface Transcription {
  words: ProcessedItem[]
  [key: string]: any
}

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
console.log("Page loaded")

const audio = document.getElementById("audio")! as HTMLAudioElement
const canvas = document.getElementById(
  "spectrum-canvas",
)! as HTMLCanvasElement
const lyrics = document.getElementById("lyrics-display")! as HTMLDivElement
const visualizer = document.getElementById("visualizer")! as HTMLElement
const recordButton = document.getElementById(
  "auto-record-btn",
)! as HTMLButtonElement
const status = document.getElementById("status")! as HTMLElement

const audioResponse = await fetch(audioFile, { mode: "cors" })
const audioBlob = await audioResponse.blob()
const audioUrl = URL.createObjectURL(audioBlob)

audio.src = audioUrl
audio.controls = true

let isPlaying: boolean = false
let animationId: number | null = null
let lyricsAnimationId: number | null = null
let lastScrollIndex: number = -1

const audioContext = new window.AudioContext()
const analyser = audioContext.createAnalyser()
analyser.fftSize = 1024

const source = audioContext.createMediaElementSource(audio)
source.connect(analyser)
analyser.connect(audioContext.destination)

audio.onplaying = async () => {
  await audioContext.resume()
  isPlaying = true
  animateLyrics()
  drawSpectrum()
}

audio.onpause = () => {
  isPlaying = false
  if (animationId) cancelAnimationFrame(animationId)
  if (lyricsAnimationId) cancelAnimationFrame(lyricsAnimationId)
}

audio.onseeked = () => {
  lastScrollIndex = -1
  if (!isPlaying) updateLyricsDisplay(audio.currentTime)
}

audio.ontimeupdate = () => {
  if (!isPlaying) {
    updateLyricsDisplay(audio.currentTime)
  }
}

audio.onended = () => {
  isPlaying = false
  if (animationId) cancelAnimationFrame(animationId)
  if (lyricsAnimationId) cancelAnimationFrame(lyricsAnimationId)
}

audio.onerror = () => {
  alert("Error loading audio")
}

const transcription = (() => {
  const data = transcriptionData as { words: Word[] }

  const words = data.words || []
  const processed: ProcessedItem[] = []

  for (let i = 0; i < words.length; i++) {
    const word: ProcessedItem = { ...words[i], type: "word" }

    if (word.end! <= word.start!) {
      const nextGap =
        i < words.length - 1 ? words[i + 1].start - word.start! : 0.3
      word.end = word.start! + Math.min(nextGap * 0.8, 0.3)
    }

    word.duration = word.end! - word.start!
    word.center = (word.start! + word.end!) / 2

    if (i > 0) {
      const gap = word.start! - words[i - 1].end
      if (gap > 2.0) {
        processed.push({ type: "break", duration: gap })
      } else if (gap > 0.8) {
        processed.push({ type: "pause", duration: gap })
      }
    }

    processed.push(word)
  }

  return { ...transcriptionData, words: processed }
})()

lyrics.replaceChildren(
  ...transcription.words.map((item, i) => {
    if (item.type === "break") {
      const br = document.createElement("div")
      br.style.height = "30px"
      return br
    } else if (item.type === "pause") {
      const pause = document.createElement("span")
      pause.textContent = "•"
      pause.style.opacity = "0.3"
      pause.style.display = "inline-block"
      pause.style.width = "40px"
      return pause
    } else {
      const word = document.createElement("span")
      word.className = "word"
      word.textContent = item.word!
      word.title = `Jump to ${Math.floor(item.start!)}s`
      word.dataset.start = String(item.start!)
      word.dataset.index = String(i)

      word.onclick = () => {
        audio.currentTime = item.start!
      }

      return word
    }
  }),
)

function animateLyrics(): void {
  const time = audio.currentTime
  const words = lyrics!.querySelectorAll<HTMLSpanElement>(".word")
  const items = transcription.words

  let wordIndex = 0
  items.forEach((item, i) => {
    if (item.type !== "word") return

    const element = words[wordIndex++]
    if (!element) return

    const distance = (time - item.center!) / (item.duration! + 0.5)
    const intensity = Math.exp(-distance * distance * 2)
    const pastFade =
      time > item.end! ? Math.exp(-(time - item.end!) * 0.5) : 1
    const final = intensity * pastFade

    element.style.opacity = String(0.3 + final * 0.7)
    const glow = final * 30
    const cyan = final
    const gray = 1 - pastFade

    const r = Math.floor(180 + 75 * (1 - cyan) * (1 - gray * 0.5))
    const g = Math.floor(180 + 75 * (1 - gray * 0.5))
    const b = Math.floor(180 + 75 * (1 - gray * 0.5) + cyan * 75)

    element.style.color = `rgb(${r}, ${g}, ${b})`
    element.style.textShadow = `0 0 ${glow}px rgba(0, 255, 255, ${
      final * 0.6
    }), 2px 2px 4px rgba(0, 0, 0, ${0.5 + final * 0.3})`
  })

  const currentIndex = items.findIndex(
    (item) => item.type === "word" && time >= item.start! && time < item.end!,
  )

  if (currentIndex >= 0 && currentIndex !== lastScrollIndex) {
    lastScrollIndex = currentIndex
    const element = lyrics!.children[currentIndex] as HTMLElement
    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "center" })
    }
  }

  if (isPlaying) {
    lyricsAnimationId = requestAnimationFrame(animateLyrics)
  }
}

function updateLyricsDisplay(time: number): void {
  if (!transcription) return

  const words = lyrics!.querySelectorAll<HTMLSpanElement>(".word")
  const items = transcription.words

  let wordIndex = 0
  items.forEach((item) => {
    if (item.type !== "word") return

    const element = words[wordIndex++]
    if (!element) return

    const isPast = time > item.end!
    const isCurrent = time >= item.start! && time < item.end!

    element.style.opacity = isCurrent ? "1" : isPast ? "0.5" : "0.3"
    element.style.color = isCurrent
      ? "rgb(180, 255, 255)"
      : isPast
        ? "rgb(150, 150, 150)"
        : "rgb(180, 180, 180)"
  })
}

function drawSpectrum(): void {
  if (!analyser || !canvas) return

  const ctx = canvas.getContext("2d")!
  const bufferLength = analyser.frequencyBinCount
  const dataArray = new Uint8Array(bufferLength)

  analyser.getByteFrequencyData(dataArray)

  const gradient = ctx.createLinearGradient(0, canvas.height, 0, 0)
  gradient.addColorStop(0, "rgb(0, 0, 0)")
  gradient.addColorStop(0.5, "rgb(0, 0, 50)")
  gradient.addColorStop(1, "rgb(0, 0, 100)")
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  const barWidth = (canvas.width / bufferLength) * 2.5
  let x = 0

  for (let i = 0; i < bufferLength; i++) {
    const barHeight = (dataArray[i] / 255) * canvas.height * 0.7
    const hue = (i / bufferLength) * 360
    const lightness = 50 + (dataArray[i] / 255) * 30

    ctx.fillStyle = `hsl(${hue}, 100%, ${lightness}%)`
    ctx.fillRect(x, canvas.height - barHeight, barWidth, barHeight)
    x += barWidth + 1
  }

  if (isPlaying) {
    animationId = requestAnimationFrame(drawSpectrum)
  }
}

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
  status.textContent = message
}

// Global state variables - beautiful and elegant! :D
let canvas: OffscreenCanvas | null = null
let ctx: OffscreenCanvasRenderingContext2D | null = null
let config: any = null
let animationId: number | null = null
let isAnimating = false

// Spectrum processing state
let spectrumEma: number[] | null = null
let previousFreqData: Float32Array | null = null
let spectralFlux = 0
let startTime = Date.now()
let sampleRate = 48000

// Default configuration
const defaultConfig = {
  numBars: 64,
  amplitudePower: 2.2,
  heightScale: 0.8,
  taperEdgesPercent: 0.1,
  drawingMethod: "arc",
  lineWidth: 2,
  fillOpacity: 0.4,
  strokeOpacity: 0.7,
  colorHueShift: 0,
  colorSpeed: 30,
  useAdvancedProcessing: false,
  frequencyScaling: "logarithmic",
  emaAlpha: 0.3,
  emaFactor: 0.95,
  spectralFluxSensitivity: 2.0,
  spectralFluxEmaAlpha: 0.2,
  showSpectralFlux: true,
}

// Message handler
self.onmessage = function (e) {
  const { type, data } = e.data

  switch (type) {
    case "init":
      if (!data.canvas) {
        break
      }
      canvas = data.canvas
      ctx = data.canvas.getContext("2d")!
      config = { ...defaultConfig, ...data.config }
      sampleRate = data.sampleRate || 48000
      self.postMessage({ type: "initialized" })
      break

    case "frequencyData":
      if (isAnimating && data.dataArray) {
        renderFrame(data.dataArray, data.audioTime)
      }
      break

    case "startAnimation":
      isAnimating = true
      self.postMessage({ type: "animationStarted" })
      break

    case "stopAnimation":
      isAnimating = false
      if (animationId) {
        cancelAnimationFrame(animationId)
        animationId = null
      }
      self.postMessage({ type: "animationStopped" })
      break

    case "updateConfig":
      config = { ...config, ...data.config }
      self.postMessage({ type: "configUpdated" })
      break

    case "resize":
      if (canvas) {
        canvas.width = data.width
        canvas.height = data.height
      }
      self.postMessage({ type: "resized" })
      break

    case "togglePlayPause":
      self.postMessage({ type: "togglePlayPause" })
      break
  }
}

function dBToLinear(db: number): number {
  if (!isFinite(db)) return 0
  return Math.pow(10, db / 20)
}

function linearToDb(linear: number): number {
  return linear <= 0 ? -100 : 20 * Math.log10(linear)
}

function getScaledFrequency(
  i: number,
  numBars: number,
  lowerFreq: number,
  upperFreq: number,
): number {
  const ratio = i / (numBars - 1)

  if (config.frequencyScaling === "logarithmic") {
    return lowerFreq * Math.pow(upperFreq / lowerFreq, ratio)
  } else {
    return lowerFreq + (upperFreq - lowerFreq) * ratio
  }
}

function computeSimpleFrequencyData(dataArray: Uint8Array): number[] {
  const { numBars } = config
  const result: number[] = []
  const binsPerBar = Math.floor(dataArray.length / numBars)

  for (let i = 0; i < numBars; i++) {
    let sum = 0
    const start = i * binsPerBar
    const end = Math.min(start + binsPerBar, dataArray.length)

    for (let j = start; j < end; j++) {
      sum += dataArray[j] / 255
    }

    result[i] = sum / (end - start)
  }

  return result
}

function computeAdvancedFrequencyData(dataArray: Float32Array): number[] {
  const nyquist = sampleRate / 2
  const { numBars } = config

  // Define frequency range
  const lowerFreq = 20
  const upperFreq = 8000

  // Calculate center frequencies for each bar
  const barCenters: number[] = []
  for (let i = 0; i < numBars; i++) {
    barCenters[i] = getScaledFrequency(i, numBars, lowerFreq, upperFreq)
  }

  // Calculate boundaries
  const barBoundaries = new Array(numBars + 1)
  barBoundaries[0] = lowerFreq
  barBoundaries[numBars] = upperFreq

  for (let i = 1; i < numBars; i++) {
    barBoundaries[i] = Math.sqrt(barCenters[i - 1] * barCenters[i])
  }

  // Calculate sigma for each band
  const barSigmas = barBoundaries.map((_, i) => {
    if (i >= numBars) return 0
    return (barBoundaries[i + 1] - barBoundaries[i]) / 2
  })

  // Weighted sums
  const barLinearSums = new Array(numBars).fill(0)
  const barWeights = new Array(numBars).fill(0)

  // Process each frequency bin
  for (let i = 0; i < dataArray.length; i++) {
    const freq = ((i + 0.5) / dataArray.length) * nyquist

    if (freq < lowerFreq || freq > upperFreq) continue

    const linearValue = dBToLinear(dataArray[i])

    // Gaussian weighting distribution
    for (let j = 0; j < numBars; j++) {
      const sigma = barSigmas[j] || 1
      const weight = Math.exp(
        -0.5 * Math.pow((freq - barCenters[j]) / sigma, 2),
      )

      barLinearSums[j] += linearValue * weight
      barWeights[j] += weight
    }
  }

  // Calculate final normalized values
  const instantFreqData: number[] = []
  for (let j = 0; j < numBars; j++) {
    const avgLinear = barWeights[j] > 0 ? barLinearSums[j] / barWeights[j] : 0
    const avgDb = linearToDb(avgLinear)
    const norm = Math.max(0, Math.min(1, (avgDb + 110) / 90))
    instantFreqData[j] = norm
  }

  // Apply EMA smoothing
  if (!spectrumEma) {
    spectrumEma = [...instantFreqData]
  } else {
    for (let i = 0; i < instantFreqData.length; i++) {
      spectrumEma[i] =
        config.emaAlpha * instantFreqData[i] +
        config.emaFactor * (1 - config.emaAlpha) * spectrumEma[i]
    }
  }

  // Update spectral flux
  updateSpectralFlux(dataArray)

  return spectrumEma
}

function updateSpectralFlux(currentData: Float32Array): void {
  if (!previousFreqData || previousFreqData.length !== currentData.length) {
    previousFreqData = new Float32Array(currentData)
    return
  }

  let currentFlux = 0

  // Sum of squared differences (only positive changes)
  for (let i = 0; i < currentData.length; i++) {
    if (isFinite(currentData[i]) && isFinite(previousFreqData[i])) {
      const diff = Math.max(0, currentData[i] - previousFreqData[i])
      currentFlux += diff * diff
    }
  }

  // Normalize and apply sensitivity
  currentFlux = Math.sqrt(Math.max(0.0001, currentFlux)) / currentData.length
  currentFlux *= config.spectralFluxSensitivity

  // Smooth with EMA
  spectralFlux =
    config.spectralFluxEmaAlpha * currentFlux +
    (1 - config.spectralFluxEmaAlpha) * spectralFlux

  // Store current data for next frame
  previousFreqData.set(currentData)
}

function createArcPath(freqData: number[]): Path2D {
  const { width, height } = canvas!
  let { amplitudePower, heightScale, taperEdgesPercent, drawingMethod } =
    config
  const numBars = freqData.length

  // Apply spectral flux modulation if using advanced processing
  if (config.useAdvancedProcessing) {
    amplitudePower *= 1 + spectralFlux * 2.5
    heightScale *= 1 + spectralFlux * 0.8
  }

  const points: Array<{ x: number; y: number }> = []
  for (let i = 0; i < numBars; i++) {
    const x = (i * width) / (numBars - 1)

    // Apply power curve
    let amplitude = Math.pow(freqData[i], amplitudePower)

    // Taper edges
    const taperWidth = Math.floor(numBars * taperEdgesPercent)
    if (i < taperWidth) {
      amplitude *= i / taperWidth
    } else if (i >= numBars - taperWidth) {
      amplitude *= (numBars - i - 1) / taperWidth
    }

    const y = -amplitude * height * heightScale
    points.push({ x, y })
  }

  const path = new Path2D()

  // Start at origin
  path.moveTo(0, 0)

  // Connect points using the selected drawing method
  for (let i = 0; i < points.length; i++) {
    const current = points[i]
    if (i === 0) {
      path.moveTo(current.x, current.y)
      continue
    }

    const prev = points[i - 1]
    const dx = current.x - prev.x
    const dy = current.y - prev.y
    const radius = dx / 2

    switch (drawingMethod) {
      case "line":
        path.lineTo(current.x, current.y)
        break

      case "bezier":
        const x1 = prev.x + dx / 3
        const y1 = prev.y
        const x2 = current.x - dx / 3
        const y2 = current.y
        path.bezierCurveTo(x1, y1, x2, y2, current.x, current.y)
        break

      case "arc":
      default:
        if (Math.abs(dy) > radius * 2) {
          const goingDown = dy > 0
          const x1 = prev.x + radius
          const y1 = prev.y
          const x2 = current.x - radius
          const y2 = current.y

          if (goingDown) {
            path.arcTo(x1, y1, x1, y1 + radius, radius)
            path.lineTo(x2, y2 - radius)
            path.arcTo(x2, y2, current.x, current.y, radius)
          } else {
            path.arcTo(x1, y1, x1, y1 - radius, radius)
            path.lineTo(x2, y2 + radius)
            path.arcTo(x2, y2, current.x, current.y, radius)
          }
        } else {
          if (Math.abs(dy) > 0) {
            const x1 = prev.x + radius
            const y1 = prev.y
            const x2 = current.x - radius
            const y2 = current.y
            path.bezierCurveTo(x1, y1, x2, y2, current.x, current.y)
          } else {
            path.lineTo(current.x, current.y)
          }
        }
        break
    }
  }

  return path
}

function createRainbowGradient(
  x: number,
  y: number,
  x2: number,
  y2: number,
  opacity: number,
): CanvasGradient {
  const gradient = ctx!.createLinearGradient(x, y, x2, y2)
  const time = (Date.now() - startTime) / 1000
  let colorSpeed = config.colorSpeed

  // Boost color cycling speed during high spectral flux
  if (config.useAdvancedProcessing) {
    colorSpeed += spectralFlux * 15
  }

  const hue = (time * colorSpeed + config.colorHueShift) % 360

  const numStops = 5
  for (let i = 0; i < numStops; i++) {
    const position = i / (numStops - 1)
    const stopHue = (hue + position * 60) % 360
    const lightness = 50 + position * 30
    let alpha = opacity * (1 - position * 0.3)

    // Increase opacity during high flux
    if (config.useAdvancedProcessing) {
      alpha = Math.min(1, alpha + spectralFlux * 0.2)
    }

    gradient.addColorStop(
      position,
      `hsla(${stopHue}, 80%, ${lightness}%, ${alpha})`,
    )
  }

  return gradient
}

function drawSpectralFlux(): void {
  if (!config.showSpectralFlux || !config.useAdvancedProcessing) return

  const { width, height } = canvas!
  const centerX = width - 150
  const centerY = height - 60
  const baseRadius = 20

  const fluxFactor = spectralFlux * 8
  const radius = baseRadius * (1 + fluxFactor)

  // Map flux to color
  const hue = 260 - spectralFlux * 260
  const chroma = 0.3 + spectralFlux * 0.4
  const lightness = 0.4 + spectralFlux * 0.4

  // Draw glow
  const gradient = ctx!.createRadialGradient(
    centerX,
    centerY,
    radius * 0.3,
    centerX,
    centerY,
    radius * 2,
  )
  gradient.addColorStop(
    0,
    `hsl(${hue}, ${chroma * 100}%, ${lightness * 100}%)`,
  )
  gradient.addColorStop(
    1,
    `hsl(${hue}, ${chroma * 100}%, ${lightness * 100}%, 0)`,
  )

  ctx!.fillStyle = gradient
  ctx!.beginPath()
  ctx!.arc(centerX, centerY, radius * 2, 0, Math.PI * 2)
  ctx!.fill()

  // Inner circle
  ctx!.fillStyle = `hsl(${hue}, ${chroma * 100}%, ${(lightness + 0.2) * 100}%)`
  ctx!.beginPath()
  ctx!.arc(centerX, centerY, radius, 0, Math.PI * 2)
  ctx!.fill()

  // Label
  ctx!.fillStyle = "rgba(255, 255, 255, 0.7)"
  ctx!.font = "12px monospace"
  ctx!.textAlign = "center"
  ctx!.fillText("FLUX", centerX, centerY + radius + 15)
}

function drawProcessingToggle(): void {
  const { width } = canvas!
  const x = width - 150
  const y = 30

  // Background
  ctx!.fillStyle = "rgba(0, 0, 0, 0.3)"
  ctx!.fillRect(x - 5, y - 15, 100, 25)

  // Text
  ctx!.fillStyle = config.useAdvancedProcessing
    ? "rgba(100, 255, 100, 0.9)"
    : "rgba(255, 255, 255, 0.7)"
  ctx!.font = "12px monospace"
  ctx!.textAlign = "left"
  ctx!.fillText(config.useAdvancedProcessing ? "ADVANCED" : "SIMPLE", x, y)

  // Click area for toggle (send message to main thread)
  // Note: We can't handle clicks in worker, main thread will handle this
}

function renderFrame(
  rawData: Float32Array | Uint8Array,
  audioTime: number,
): void {
  if (!canvas || !ctx) return

  const { width, height } = canvas
  const { lineWidth, fillOpacity, strokeOpacity } = config

  // Clear with trail effect
  ctx.fillStyle = "rgba(0, 0, 0, 0.05)"
  ctx.fillRect(0, 0, width, height)

  // Process frequency data
  let freqData: number[]
  if (config.useAdvancedProcessing && rawData instanceof Float32Array) {
    freqData = computeAdvancedFrequencyData(rawData)
  } else {
    const byteArray =
      rawData instanceof Uint8Array
        ? rawData
        : new Uint8Array(
            rawData.map((v) =>
              Math.max(0, Math.min(255, ((v + 140) * 255) / 140)),
            ),
          )
    freqData = computeSimpleFrequencyData(byteArray)
  }

  const path = createArcPath(freqData)

  // Set up transform to center vertically
  ctx.save()
  ctx.translate(0, height / 2)

  // Fill the path
  if (fillOpacity > 0) {
    const fillGradient = createRainbowGradient(
      0,
      -height * 0.4,
      0,
      0,
      fillOpacity,
    )
    ctx.fillStyle = fillGradient
    ctx.fill(path)

    // Mirror fill below
    ctx.save()
    ctx.scale(1, -1)
    ctx.fill(path)
    ctx.restore()
  }

  // Stroke the path
  if (strokeOpacity > 0) {
    const strokeGradient = createRainbowGradient(
      0,
      -height * 0.4,
      0,
      0,
      strokeOpacity,
    )
    ctx.strokeStyle = strokeGradient
    ctx.lineWidth = lineWidth
    ctx.stroke(path)

    // Mirror stroke below
    ctx.save()
    ctx.scale(1, -1)
    ctx.stroke(path)
    ctx.restore()
  }

  ctx.restore()

  // Draw UI elements
  drawProcessingToggle()
  drawSpectralFlux()
}

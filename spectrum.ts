export interface SpectrumConfig {
  numBars: number
  amplitudePower: number
  heightScale: number
  taperEdgesPercent: number
  drawingMethod: "line" | "bezier" | "arc"
  lineWidth: number
  fillOpacity: number
  strokeOpacity: number
  colorHueShift: number
  colorSpeed: number
}

export interface Point {
  x: number
  y: number
}

export interface PathData {
  points: Point[]
  drawingMethod: "line" | "bezier" | "arc"
  closePath: boolean
  startPoint: Point
  endPoint: Point
}

export class SpectrumVisualizer {
  private ctx: CanvasRenderingContext2D
  private analyser: AnalyserNode
  private canvas: HTMLCanvasElement
  private config: SpectrumConfig
  private startTime: number = 0

  constructor(
    canvas: HTMLCanvasElement,
    analyser: AnalyserNode,
    config: Partial<SpectrumConfig> = {},
  ) {
    this.canvas = canvas
    this.ctx = canvas.getContext("2d")!
    this.analyser = analyser
    this.startTime = Date.now()

    this.config = {
      numBars: 32,
      amplitudePower: 2.0,
      heightScale: 0.7,
      taperEdgesPercent: 0.1,
      drawingMethod: "arc",
      lineWidth: 3,
      fillOpacity: 0.6,
      strokeOpacity: 0.8,
      colorHueShift: 0,
      colorSpeed: 30,
      ...config,
    }
  }

  public updateConfig(newConfig: Partial<SpectrumConfig>) {
    this.config = { ...this.config, ...newConfig }
  }

  private computeFrequencyData(): number[] {
    const bufferLength = this.analyser.frequencyBinCount
    const dataArray = new Uint8Array(bufferLength)
    this.analyser.getByteFrequencyData(dataArray)

    const { numBars } = this.config
    const result: number[] = []

    // Group frequency bins into bars
    const binsPerBar = Math.floor(bufferLength / numBars)

    for (let i = 0; i < numBars; i++) {
      let sum = 0
      const start = i * binsPerBar
      const end = Math.min(start + binsPerBar, bufferLength)

      for (let j = start; j < end; j++) {
        // Convert from dB to linear scale (0-1)
        sum += dataArray[j] / 255
      }

      result[i] = sum / (end - start)
    }

    return result
  }

  private createArcPath(freqData: number[]): PathData {
    const { width, height } = this.canvas
    const { amplitudePower, heightScale, taperEdgesPercent, drawingMethod } =
      this.config
    const numBars = freqData.length

    const points: Point[] = []
    for (let i = 0; i < numBars; i++) {
      const x = (i * width) / (numBars - 1)

      // Apply power curve to emphasize peaks
      let amplitude = Math.pow(freqData[i], amplitudePower)

      // Taper the edges for smoother visual
      const taperWidth = Math.floor(numBars * taperEdgesPercent)
      if (i < taperWidth) {
        amplitude *= i / taperWidth
      } else if (i >= numBars - taperWidth) {
        amplitude *= (numBars - i - 1) / taperWidth
      }

      // Map amplitude to canvas height
      const y = -amplitude * height * heightScale
      points.push({ x, y })
    }

    return {
      points,
      drawingMethod,
      closePath: false,
      startPoint: { x: 0, y: 0 },
      endPoint: { x: width, y: 0 },
    }
  }

  private createPath(pathData: PathData): Path2D {
    const { points, drawingMethod, closePath, startPoint, endPoint } =
      pathData
    const path = new Path2D()

    // Start at defined start point
    path.moveTo(startPoint.x, startPoint.y)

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
            // Up or down arcs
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
            // Small vertical change, use bezier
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

    if (closePath) {
      path.lineTo(endPoint.x, endPoint.y)
      path.lineTo(startPoint.x, startPoint.y)
    }

    return path
  }

  private createRainbowGradient(
    x: number,
    y: number,
    x2: number,
    y2: number,
    opacity: number,
  ): CanvasGradient {
    const gradient = this.ctx.createLinearGradient(x, y, x2, y2)
    const time = (Date.now() - this.startTime) / 1000
    const hue =
      (time * this.config.colorSpeed + this.config.colorHueShift) % 360

    // Create gradient with shifting hue
    const numStops = 5
    for (let i = 0; i < numStops; i++) {
      const position = i / (numStops - 1)
      const stopHue = (hue + position * 60) % 360
      const lightness = 50 + position * 30
      const alpha = opacity * (1 - position * 0.3)

      gradient.addColorStop(
        position,
        `hsla(${stopHue}, 80%, ${lightness}%, ${alpha})`,
      )
    }

    return gradient
  }

  private drawProgressRing(progress: number) {
    const { width, height } = this.canvas
    const centerX = width - 80
    const centerY = height - 80
    const radius = 30

    // Progress ring
    const startAngle = -Math.PI / 2
    const endAngle = startAngle + progress * Math.PI * 2

    const gradient = this.ctx.createConicGradient(0, centerX, centerY)
    gradient.addColorStop(0, "#60a5fa")
    gradient.addColorStop(0.5, "#a78bfa")
    gradient.addColorStop(1, "#60a5fa")

    this.ctx.strokeStyle = gradient
    this.ctx.lineWidth = 4
    this.ctx.beginPath()
    this.ctx.arc(centerX, centerY, radius, startAngle, endAngle)
    this.ctx.stroke()
  }

  public render(progress: number): void {
    const { width, height } = this.canvas
    const { lineWidth, fillOpacity, strokeOpacity } = this.config

    // Clear with subtle trail effect
    this.ctx.fillStyle = "rgba(0, 0, 0, 0.05)"
    this.ctx.fillRect(0, 0, width, height)

    // Get frequency data and create path
    const freqData = this.computeFrequencyData()
    const pathData = this.createArcPath(freqData)
    const path = this.createPath(pathData)

    // Set up transform to center vertically
    this.ctx.save()
    this.ctx.translate(0, height / 2)

    // Fill the path
    if (fillOpacity > 0) {
      const fillGradient = this.createRainbowGradient(
        0,
        -height * 0.4,
        0,
        0,
        fillOpacity,
      )
      this.ctx.fillStyle = fillGradient
      this.ctx.fill(path)

      // Mirror fill below
      this.ctx.save()
      this.ctx.scale(1, -1)
      this.ctx.fill(path)
      this.ctx.restore()
    }

    // Stroke the path
    if (strokeOpacity > 0) {
      const strokeGradient = this.createRainbowGradient(
        0,
        -height * 0.4,
        0,
        0,
        strokeOpacity,
      )
      this.ctx.strokeStyle = strokeGradient
      this.ctx.lineWidth = lineWidth
      this.ctx.stroke(path)

      // Mirror stroke below
      this.ctx.save()
      this.ctx.scale(1, -1)
      this.ctx.stroke(path)
      this.ctx.restore()
    }

    this.ctx.restore()

    // Draw progress ring
    this.drawProgressRing(progress)
  }
}

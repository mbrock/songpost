declare module "*.mp3" {
  const src: string
  export default src
}

declare module "*.json" {
  const value: any
  export default value
}

declare module "*.txt" {
  const content: string
  export default content
}

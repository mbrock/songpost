import { OnResolveArgs, PluginBuilder, type BunPlugin, $ } from "bun"

const base64Loader: BunPlugin = {
  name: "base64-loader",
  setup(build: PluginBuilder) {
    build.onLoad({ filter: /\.base64$/ }, async (args) => {
      const wasmBytes = await Bun.file(args.path).text()
      return {
        contents: `export default Uint8Array.fromBase64(${JSON.stringify(wasmBytes)})`,
        loader: "js",
      }
    })
  },
}

export default base64Loader

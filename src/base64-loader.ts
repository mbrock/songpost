import { PluginBuilder, type BunPlugin, $ } from "bun"

const base64Loader: BunPlugin = {
  name: "base64-loader",
  setup(build: PluginBuilder) {
    build.onLoad({ filter: /\.base64$/ }, async (args) => {
      const text = await import(args.path, {
        with: { type: "text" },
      })
      return {
        contents: `export default Uint8Array.fromBase64(${JSON.stringify(
          text.default,
        )})`,
        loader: "js",
      }
    })
  },
}

export default base64Loader

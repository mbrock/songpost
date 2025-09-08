import base64Loader from "./src/base64-loader.ts"

const result = await Bun.build({
  entrypoints: ["./index.html"],
  outdir: "./dist",
  target: "browser",
  plugins: [base64Loader],
  format: "esm",
  minify: false,
  sourcemap: "inline",
})

if (!result.success) {
  console.error("Build failed:")
  for (const log of result.logs) {
    console.error(log)
  }
  process.exit(1)
}

console.log("Build successful!")

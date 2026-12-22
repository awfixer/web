// Builds the vendored Medusa plugins under medusa/plugins and syncs their
// compiled output into node_modules so Medusa's plugin loader and admin
// bundler can resolve them by package name. Run before `medusa build`,
// `medusa develop`, and `medusa db:migrate`.
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const medusaBin = path.join(rootDir, "node_modules", ".bin", "medusa")
const pluginDirs = [
  "medusa-plugin-notification-emails",
  "medusa-plugin-automations",
  "reorder",
]

for (const dirName of pluginDirs) {
  const pluginDir = path.join(rootDir, "plugins", dirName)
  const pkg = JSON.parse(
    fs.readFileSync(path.join(pluginDir, "package.json"), "utf8")
  )

  console.log(`[plugins] Building ${pkg.name}...`)
  const result = spawnSync(medusaBin, ["plugin:build"], {
    cwd: pluginDir,
    stdio: "inherit",
    env: process.env,
  })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }

  const sourceServerDir = path.join(pluginDir, ".medusa", "server")
  if (!fs.existsSync(sourceServerDir)) {
    console.error(`[plugins] Missing build output: ${sourceServerDir}`)
    process.exit(1)
  }

  const installedDir = path.join(rootDir, "node_modules", pkg.name)
  fs.mkdirSync(installedDir, { recursive: true })
  fs.copyFileSync(
    path.join(pluginDir, "package.json"),
    path.join(installedDir, "package.json")
  )
  const installedServerDir = path.join(installedDir, ".medusa", "server")
  fs.rmSync(installedServerDir, { recursive: true, force: true })
  fs.mkdirSync(path.dirname(installedServerDir), { recursive: true })
  fs.cpSync(sourceServerDir, installedServerDir, { recursive: true })
  console.log(`[plugins] Synced ${pkg.name} -> node_modules`)
}

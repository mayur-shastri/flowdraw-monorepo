import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = new URL("../src/fixtures/multiplayer.json", import.meta.url);
const target = new URL("../src/fixtures/multiplayer.svg", import.meta.url);
const server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const { exportDiagramSvg } = await server.ssrLoadModule("/src/utils/exportSvg.ts");
  const { elements, connections } = JSON.parse(await readFile(source, "utf8"));
  await writeFile(target, exportDiagramSvg(elements, connections, { background: "#ffffff", padding: 14 }) + "\n");
} finally {
  await server.close();
}

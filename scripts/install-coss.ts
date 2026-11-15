import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  generateRegistry,
  licenseUrl,
  registryList,
  registryText,
} from "./ui-registry.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const names = [
  ...new Set([
    ...(await registryList(root, "coss")),
    ...process.argv.slice(2).map((name) => name.replace(/^@coss\//, "")),
  ]),
];
const { generated } = await generateRegistry(root, "coss", names);
for (const [filename, content] of generated) {
  const target = path.join(root, "frontend", filename);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content);
  console.log(filename);
}
await writeFile(
  path.join(root, "frontend/src/features/core/ui/coss/LICENSE"),
  await registryText(licenseUrl),
);

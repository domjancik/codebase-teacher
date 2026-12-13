// Isolated test processes opt into a synthetic pack, independent of local installs.
import { fileURLToPath } from "node:url";
process.env.TEACHER_PACK = fileURLToPath(new URL("./example-pack.json", import.meta.url));

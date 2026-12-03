// Copy of ext/ without _metadata: Chrome writes that folder into the live install,
// and loadUnpacked refuses any name starting with "_".
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const src = new URL("../ext", import.meta.url).pathname;
export const EXT = fs.mkdtempSync(path.join(os.tmpdir(), "bastion-"));
fs.cpSync(src, EXT, { recursive: true, filter: f => !path.relative(src, f).startsWith("_") });

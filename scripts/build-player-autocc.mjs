import { readFile, writeFile } from "node:fs/promises";

const src = await readFile("src/YouTube.PlayerAutoCC.mjs", "utf8");
// Strip ES `export ` keywords and wrap in a clean self-executing IIFE for Surge JSC & WebView
const stripped = src
	.replace(/^export\s+(function|const|let|class)\s+/gm, "$1 ")
	.replace(
		/if\s*\(typeof\s+\$done\s*===\s*"function"[\s\S]*$/,
		"if (typeof $done === \"function\") {\n\texecuteSurgeAutoCCRuntime();\n}\n",
	);

const banner = `// Hey-sayiwanna YouTube Bilingual v45.0.0 — Standalone Player & GetWatch Auto-Caption Runtime\n(() => {\n"use strict";\n`;
const footer = `\n})();\n`;

await writeFile("player-autocc.v45.js", banner + stripped + footer, "utf8");
console.log("Built player-autocc.v45.js");

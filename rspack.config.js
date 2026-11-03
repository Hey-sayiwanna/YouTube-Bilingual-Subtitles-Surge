import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@rspack/cli";
import rspack from "@rspack/core";
import NodePolyfillPlugin from "node-polyfill-webpack-plugin";
import pkg from "./package.json" with { type: "json" };

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

// v40 ships three independent bundles. They share all code and differ only in
// which language models are compiled in (src/profiles/*.mjs):
//   en    -> English model
//   cjk   -> Japanese + Korean models
//   other -> no model (generic standard for every other language)
// YouTube.Bilingual.sgmodule routes each timedtext request by its lang= parameter.
// v42 (minimal): only the "other" bundle changes. Chinese tracks (lang=zh*)
// are always routed there, and the v42 fix only touches the Chinese
// pass-through. The en / cjk bundles stay the committed v41 files untouched.
// To rebuild them later, add them back here with their own new file names.
const bundles = { other: "other" };
const fileVersion = { other: "v42zh" };

export default Object.entries(bundles).map(([name, profile]) =>
	defineConfig({
		name,
		entry: { [`Translate.response.youtube-fix-${fileVersion[name]}-${name}`]: "./src/YouTube.Translate.response.js" },
		resolve: { alias: { "asr-profiles": path.join(projectRoot, "src/profiles", `${profile}.mjs`) } },
		output: {
			path: projectRoot,
			filename: "[name].bundle.js",
			chunkFormat: false,
			clean: false,
			library: { type: "module" },
		},
		plugins: [
			new NodePolyfillPlugin(),
			new rspack.BannerPlugin({
				banner: `console.log('Hey-sayiwanna YouTube Bilingual v${pkg.version} [${name}]');`,
				raw: true,
			}),
		],
		devtool: false,
		performance: false,
	}),
);

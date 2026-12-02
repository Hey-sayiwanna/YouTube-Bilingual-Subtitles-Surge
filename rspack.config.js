import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@rspack/cli";
import rspack from "@rspack/core";
import NodePolyfillPlugin from "node-polyfill-webpack-plugin";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(projectRoot, "package.json"), "utf8"));

// v47 rebuilds all three language-routed bundles (more Google for long captions, later native filler).
const bundles = { en: "en", cjk: "cjk", other: "other" };
const fileVersion = { en: "v47", cjk: "v47", other: "v47" };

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

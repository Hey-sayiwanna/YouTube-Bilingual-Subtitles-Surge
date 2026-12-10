import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@rspack/cli";
import rspack from "@rspack/core";
import NodePolyfillPlugin from "node-polyfill-webpack-plugin";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(projectRoot, "package.json"), "utf8"));

// v50 unifies Google & Microsoft translation outbound policy with case-insensitive Surge group matching and keeps Google batching 100% identical to v47.
// v51 packs Microsoft (Engine=microsoft) captions into a few large POST batches (fewer proxy connection setups) with adaptive split; Google batching unchanged.
const bundles = { en: "en", cjk: "cjk", other: "other" };
const fileVersion = { en: "v51", cjk: "v51", other: "v51" };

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

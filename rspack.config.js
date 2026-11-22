import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@rspack/cli";
import rspack from "@rspack/core";
import NodePolyfillPlugin from "node-polyfill-webpack-plugin";
import pkg from "./package.json" with { type: "json" };

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

// v43 rebuilds all three language-routed bundles so bounded ASR/Broadcast
// concurrency, auto-redirect=false on Google Translate, immediate rate-limit
// circuit breaking (no bisect storm on HTTP 302/429 sorry/index), and
// Microsoft Edge Translate automatic failover apply to en, cjk, and other.
const bundles = { en: "en", cjk: "cjk", other: "other" };
const fileVersion = { en: "v43", cjk: "v43", other: "v43" };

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

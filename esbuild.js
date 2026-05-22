const esbuild = require("esbuild");
const path = require("path");
const fs = require("fs");

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");

/**
 * @type {import('esbuild').Plugin}
 */
const esbuildProblemMatcherPlugin = {
  name: "esbuild-problem-matcher",

  setup(build) {
    build.onStart(() => {
      console.log("[watch] build started");
    });
    build.onEnd((result) => {
      result.errors.forEach(({ text, location }) => {
        console.error(`✘ [ERROR] ${text}`);
        if (location) {
          console.error(`    ${location.file}:${location.line}:${location.column}`);
        }
      });
      console.log("[watch] build finished");
    });
  },
};

async function main() {
  const ctx = await esbuild.context({
    entryPoints: ["src/extension.ts"],
    bundle: true,
    format: "cjs",
    minify: production,
    sourcemap: !production,
    sourcesContent: false,
    platform: "node",
    target: "node16",
    outfile: "dist/extension.js",
    external: ["vscode"],
    logLevel: "silent",
    plugins: [
      /* add to the end of plugins array */
      esbuildProblemMatcherPlugin,
    ],
  });

  // Webview用のアセットディレクトリを作成してコピーする
  const distWebviewDir = path.join(__dirname, "dist", "webview");
  if (!fs.existsSync(distWebviewDir)) {
    fs.mkdirSync(distWebviewDir, { recursive: true });
  }

  // Webviewアセットコピー用の関数
  const copyWebviewAssets = () => {
    const srcWebviewDir = path.join(__dirname, "src", "webview");
    if (fs.existsSync(srcWebviewDir)) {
      const files = fs.readdirSync(srcWebviewDir);
      files.forEach((file) => {
        const srcPath = path.join(srcWebviewDir, file);
        const destPath = path.join(distWebviewDir, file);
        if (fs.statSync(srcPath).isFile()) {
          fs.copyFileSync(srcPath, destPath);
          console.log(`Copied ${file} to dist/webview/`);
        }
      });
    }
  };

  // 初回コピー
  try {
    copyWebviewAssets();
  } catch (err) {
    console.error("Failed to copy webview assets:", err);
  }

  if (watch) {
    await ctx.watch();
    // 簡易的にアセットの変更も監視するためにwatch中に定期的にコピーするか、
    // ここではシンプルにファイル変更イベントなどをバインドしてもよいですが、
    // 開発時は手動ビルドでも十分なため、基本的なwatchのみとします。
  } else {
    await ctx.rebuild();
    await ctx.dispose();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

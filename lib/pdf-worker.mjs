import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { getDocument, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";

const require = createRequire(import.meta.url);
const assets = dirname(require.resolve("pdfjs-dist/package.json"));
const assetPath = (folder) => join(assets, folder).replaceAll("\\", "/") + "/";
const MAX_PAGES = 20;
const MAX_TEXT_BYTES = 24 * 1024;

async function extractText(data) {
  const task = getDocument({
    data,
    cMapUrl: assetPath("cmaps"),
    standardFontDataUrl: assetPath("standard_fonts"),
    cMapPacked: true,
    isEvalSupported: false,
    useWasm: false,
    stopAtErrors: true,
    verbosity: VerbosityLevel.ERRORS,
  });

  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) return { tooLong: true };

    let text = "";
    let bytes = 0;
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      // The document task is destroyed below, including when we stop reading mid-page.
      for await (const { items } of page.streamTextContent().values({ preventCancel: true })) {
        for (const item of items) {
          if (!("str" in item)) continue;
          const part = item.hasEOL ? item.str + "\n" : item.str;
          bytes += Buffer.byteLength(part, "utf8");
          if (bytes > MAX_TEXT_BYTES) return { tooLong: true };
          text += part;
        }
      }
      page.cleanup();
      text += "\n";
    }
    return { text: text.trim() };
  } finally {
    await task.destroy();
  }
}

parentPort.postMessage(await extractText(workerData));

import * as pdf from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Fetch only the bundled reader before file selection. No document data
// enters a fetch request, even for password-protected files.
let ready;
export function prepareReader() {
  if (!ready) {
    ready = fetch(workerUrl)
      .then(async (response) => {
        if (!response.ok) throw new Error('Unable to load the PDF reader');
        const source = await response.arrayBuffer();
        pdf.GlobalWorkerOptions.workerSrc = URL.createObjectURL(
          new Blob([source], { type: 'text/javascript' }),
        );
      })
      .catch((error) => {
        ready = null;
        throw error;
      });
  }
  return ready;
}

export async function readPdf(file, password) {
  const task = pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    password,
    isEvalSupported: false,
  });
  try {
    const doc = await task.promise;
    const lines = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      const sorted = items
        .filter((i) => i.str?.trim())
        .map((i) => ({ x: i.transform[4], y: i.transform[5], str: i.str.trim() }))
        .sort((a, b) => b.y - a.y);
      const groups = [];
      for (const item of sorted) {
        if (!groups.length || groups.at(-1)[0].y - item.y > 2) groups.push([]);
        groups.at(-1).push(item);
      }
      for (const group of groups) {
        group.sort((a, b) => a.x - b.x);
        lines.push({ text: group.map((i) => i.str).join(' '), items: group });
      }
      page.cleanup();
    }
    return lines;
  } finally {
    await task.destroy();
  }
}

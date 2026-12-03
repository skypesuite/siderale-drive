// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');

// Builds PDFs from the HTML manuals. Run through scripts/make-manuals.mjs only.
app.on('window-all-closed', () => {
  /* keep the process alive until every PDF is written */
});

app.whenReady().then(async () => {
  const jobs = JSON.parse(process.env.PDF_JOBS || '[]');
  if (!Array.isArray(jobs) || jobs.length === 0) {
    console.error('No PDF jobs');
    app.exit(1);
    return;
  }
  const win = new BrowserWindow({
    show: false,
    width: 1000,
    height: 1400,
    backgroundColor: '#ffffff',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.on('did-fail-load', (_e, code, description, url) => {
    console.error(`[pdf] failed to load ${url}: ${code} ${description}`);
  });
  try {
    for (const job of jobs) {
      await win.loadFile(job.html);
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const pdf = await win.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: { marginType: 'none' },
        preferCSSPageSize: true,
      });
      fs.writeFileSync(job.pdf, pdf);
      console.log(`[pdf] wrote ${job.pdf} (${pdf.length} bytes)`);
    }
    win.destroy();
    app.exit(0);
  } catch (error) {
    console.error('[pdf] error', error);
    win.destroy();
    app.exit(1);
  }
});

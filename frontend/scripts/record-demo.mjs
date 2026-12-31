// Run after npm run build. Records only the bundled fictional statement.
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const output = resolve(process.argv[2] || '../../FinSight-launch');
await mkdir(output, { recursive: true });
const directory = await mkdtemp(join(tmpdir(), 'finsight-capture-'));
const server = await preview({preview: {host:'127.0.0.1',port:4194,strictPort:true}});
const browser = await chromium.launch();
try {
  const size = {width:1280, height:800};
  const page = await browser.newPage({viewport:size, recordVideo:{dir:directory,size}, reducedMotion:'reduce'});
  const video = page.video();
  await page.route('**/api/**', route=>route.fulfill({status:401,json:{}}));
  await page.goto('http://127.0.0.1:4194/');
  await page.getByText('Explore Demo Workspace').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const start=performance.now();
  const until = async seconds=>page.waitForTimeout(Math.max(0,start+1000*seconds-performance.now()));
  await page.screenshot({path:join(output,'FinSight-home.png')});
  await until(2.3);
  await page.getByText('Analyse a statement locally').click();
  await page.getByText(/Ready offline/).waitFor();
  await until(4.2);
  await page.getByLabel('Choose statement').setInputFiles('public/data/upi-demo.csv');
  await until(6);
  await page.getByText('Review locally').click();
  await page.getByText('Balances match').waitFor();
  await until(7.3);
  await page.getByText('Balances match').evaluate(el=>el.closest('.panel').scrollIntoView({block:'center',behavior:'smooth'}));
  await until(10);
  await page.screenshot({path:join(output,'FinSight-statement.png')});
  await until(11);
  await page.getByText('Download categorized CSV').click();
  await until(12);
  await page.getByText('Back to FinSight',{exact:false}).click();
  await page.getByText('Explore Demo Workspace').click();
  await page.getByLabel('Financial summary').waitFor();
  await page.getByLabel('Financial summary').evaluate(el=>el.scrollIntoView({block:'start'}));
  await until(14.5);
  await page.screenshot({path:join(output,'FinSight-dashboard.png')});
  await until(16);
  await page.close();
  const source=await video.path();
  const length = Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',source],{encoding:'utf8'}));
  execFileSync('ffmpeg',['-v','error','-n','-ss',String(Math.max(0,length-15.9)),'-i',source,'-t','15',
    '-vf','fps=25,tpad=stop_mode=clone:stop_duration=1','-an','-vcodec','libx264','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',join(output,'FinSight-demo.mp4')]);
} finally {
  await browser.close();
  server.httpServer.close();
}

import {readFile, mkdir} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../../..");
const app=path.join(root,"apps/web");
const html=await readFile(path.join(app,".next/server/app/index.html"),"utf8");
const body=html.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1];
if(!body)throw new Error("The production build did not contain a prerendered homepage.");
const cleanBody=body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"");
const css=await Promise.all([
  readFile(path.join(root,"packages/tokens/src/styles.css"),"utf8"),
  readFile(path.join(app,"src/app/styles.css"),"utf8"),
  readFile(path.join(app,"src/app/foundation.css"),"utf8")
]);
const output=path.join(root,"docs/screenshots");
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:"chrome",headless:true});
try{
 for(const width of [375,768,1440])for(const theme of ["light","dark"]){
  const page=await browser.newPage({viewport:{width,height:1000},deviceScaleFactor:1});
  await page.setContent(`<!doctype html><html lang="en" data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.join("\n")}</style></head><body>${cleanBody}</body></html>`,{waitUntil:"load"});
  await page.screenshot({path:path.join(output,`home-${width}-${theme}.png`),fullPage:true,animations:"disabled"});
  await page.close();
 }
}finally{await browser.close();}
console.log(`Wrote six screenshots to ${path.relative(root,output)} from the production prerender and source styles.`);

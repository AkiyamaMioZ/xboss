import {build,transform} from 'esbuild';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const packed=await build({
  entryPoints:['static/app.js'],bundle:true,format:'iife',target:'es2022',charset:'utf8',write:false,
  define:{__PARTNER_DEMO__:'true'},minify:true,legalComments:'none'
});
const get=file=>readFile('static/'+file,'utf8');
const js=packed.outputFiles[0].text;
const style=(await transform(await get('app.css'),{loader:'css',target:'es2022',minify:true,charset:'utf8'})).code;
const logo='data:image/svg+xml;base64,'+Buffer.from(await get('mark.svg')).toString('base64');
const license=(await get('lucide-LICENSE.txt')).replaceAll('--','—');
const hash=createHash('sha256').update(js).digest('base64');
if(/<\/script/i.test(js))throw Error('Unexpected script tag');
if(/\/api\/|\/env\.json|\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b/.test(js)){
  throw Error('公开演示不能包含台账接口或网络请求，请核对构建开关');
}
const html=(await get('index.html'))
 .replace(/^\s*<link rel="modulepreload".*\n/gm,'')
 .replace('  <link rel="stylesheet" href="/app.css">',()=>`  <style>${style}</style>`)
 .replace(/<script type="module".*?<\/script>/,'')
 .replaceAll('/mark.svg',logo)
 .replace('</body>',()=>`<!-- Lucide icons\n${license}\n--><script>${js}</script>\n</body>`);
await mkdir('build',{recursive:true});
await writeFile('build/demo.html',html);
console.log('演示页面',Buffer.byteLength(html),'bytes','gzip',gzipSync(html).length,'bytes','sha256-'+hash);


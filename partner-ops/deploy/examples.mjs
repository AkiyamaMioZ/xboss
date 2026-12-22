import {writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {demo} from '../static/fixtures.js';
import {today} from '../static/domain.js';
import {report,reportFile} from '../static/brief.js';
import {templates,incoming,csvContent} from '../static/exchange.js';
import {codeImage} from '../static/share.js';

const day=today();
const root=fileURLToPath(new URL('../build/examples/',import.meta.url));
await mkdir(root,{recursive:true});
const put=(name,content)=>writeFile(join(root,name),content);
await put('双周简报示例.html',reportFile(report(demo(day),14,day)));
await put('扫码访问.png',Buffer.from(codeImage.split(',')[1],'base64'));
const kinds=['partners','contacts','orders','visits','inputs','voices'];
const files=kinds.map((key,i)=>['0'+(i+1)+'-'+incoming[key]+'模板.csv',templates[key]]);
for(const [name,columns] of files)await put(name,csvContent([columns]));
await put('list.json',JSON.stringify(files.map(([name])=>name)));


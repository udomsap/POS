import {mkdirSync,readdirSync,copyFileSync,existsSync} from 'node:fs';
import path from 'node:path';
// Keep content-addressed JS/CSS so tabs from previous deployments can finish work.
const source=path.resolve('dist/client/_next/static'),target=path.resolve('compat-assets');
export function retainAssets(from=source,to=target){if(!existsSync(from))return;mkdirSync(to,{recursive:true});for(const e of readdirSync(from,{withFileTypes:true})){if(e.isDirectory())retainAssets(path.join(from,e.name),path.join(to,e.name));else if(/-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(e.name)&&!existsSync(path.join(to,e.name)))copyFileSync(path.join(from,e.name),path.join(to,e.name));}}
retainAssets();

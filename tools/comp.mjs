import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
const require = createRequire('/home/sprite/org/workspace/.worktrees/opencoaster-clearance/package.json');
const { chromium } = require('@playwright/test');
const ids = [...new Set(readdirSync('out').filter(f=>f.endsWith('-before.png')).map(f=>f.slice(0,-11)))];
const b = await chromium.launch(); const p = await b.newPage({viewport:{width:1920,height:560}});
const stats=[];
for (const id of ids) {
  const a = 'data:image/png;base64,'+readFileSync(`out/${id}-before.png`).toString('base64');
  const c = 'data:image/png;base64,'+readFileSync(`out/${id}-after.png`).toString('base64');
  await p.setContent(`<body style="margin:0;background:#000"><canvas id=c width=1920 height=560></canvas></body>`);
  const n = await p.evaluate(async ([a,c,id])=>{
    const ld=s=>new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.src=s});
    const [A,C]=[await ld(a),await ld(c)];
    const cv=document.getElementById('c'),x=cv.getContext('2d');
    x.drawImage(A,0,20);x.drawImage(C,960,20);
    const da=x.getImageData(0,20,960,540),dc=x.getImageData(960,20,960,540);
    let n=0;const o=x.createImageData(960,540);
    for(let i=0;i<da.data.length;i+=4){const d=Math.abs(da.data[i]-dc.data[i])+Math.abs(da.data[i+1]-dc.data[i+1])+Math.abs(da.data[i+2]-dc.data[i+2]);if(d>30){n++;o.data[i]=255;o.data[i+3]=110;}}
    const t=document.createElement('canvas');t.width=960;t.height=540;t.getContext('2d').putImageData(o,0,0);
    //x.drawImage(t,960,20);
    x.fillStyle='#fff';x.font='16px sans-serif';x.fillText('BEFORE (main)  '+id,8,15);x.fillText('AFTER (fix)',968,15);
    return n;
  },[a,c,id]);
  await p.screenshot({path:`comp/${id}.png`}); stats.push([id,n]);
}
await b.close(); for (const [id,n] of stats) console.log(n, id);

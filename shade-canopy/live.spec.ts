import {expect,test} from '@playwright/test';
import {writeFileSync} from 'node:fs';
test.use({serviceWorkers:'block'});
for(const renderer of ['WebGL2','Canvas2D'])test(renderer+' production placement',async ({page})=>{
  test.setTimeout(120000);
  const url=process.env.SITE??'http://127.0.0.1:4173/';
  const root='.local/'+(process.env.SITE?'live':'dry')+'-'+renderer;
  await page.route('**/*',route=>{const u=new URL(route.request().url());return u.origin===new URL(url).origin||['data:','blob:'].includes(u.protocol)?route.continue():route.abort()});
  await page.addInitScript((backend)=>{
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(id,...args){
      if(backend==='Canvas2D'&&id==='webgl2')return null;
      const context=get.call(this,id,...args);
      if(context) this.dataset.contextType=id;
      return context;
    }
  },renderer);
  await page.goto(url,{waitUntil:'domcontentloaded'});
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  const [file]=await Promise.all([page.waitForEvent('filechooser',{timeout:60000}),btn('Import save file').click({timeout:60000})]);
  await file.setFiles('.local/Savanna.ocsave');
  await btn('Pause').click({timeout:60000});
  await btn('Zoo tools').click();
  await btn('Exhibit 1').click();
  await btn('Habitat features').click();
  await btn('Shade canopy, $12.00').click();
  await expect(page.locator('body')).toContainText(/Shelter capacity\s*0 \/ ≥ 2/);
  const canvases=await page.evaluate(()=>Array.from(document.querySelectorAll('canvas')).filter(c=>c.clientWidth>1000).map(c=>[c.id,c.dataset.contextType]));
  expect(canvases.some(c=>c[0]==='game'&&c[1]===(renderer==='WebGL2'?'webgl2':'2d'))).toBeTruthy();
  const bundle=await page.locator('script[type="module"][src]').last().getAttribute('src');
  await page.mouse.move(624,283);
  const label=page.locator('.placement-label:visible');
  await expect(label).toHaveText(/Shelters Exhibit 1 \(\+4\)/,{timeout:8000});
  const hover=await label.innerText();
  await page.screenshot({path:root+'-hover.png'});
  await page.mouse.click(624,283);
  await page.mouse.move(1000,730);
  await expect(page.locator('body')).toContainText(/Shelter capacity\s*4 \/ ≥ 2/);
  await expect(page.locator('body')).toContainText(/Suitability\s*98%/);
  await page.waitForTimeout(700);
  await page.screenshot({path:root+'-placed.png'});
  const report={url,renderer,bundle,canvases,hover,shelter:[0,4],suitability:'98%'};
  console.log(report);writeFileSync(root+'.json',JSON.stringify(report,null,2)+'\n');
});

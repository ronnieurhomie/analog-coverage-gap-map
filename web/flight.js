// The relief and route use DEM heights. Lighting, grain and skies are illustrative.
const size = 512;
const metres = 1920 / size;
const width = 800, height = 480;
const limit = (value, max) => Math.min(max, Math.max(0, value));

export function prepareFlight(site, sample) {
  const elevations = new Float32Array(size * size);
  const lighting = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      elevations[y * size + x] = sample(site.grid, x / 8, y / 8);
    }
  }
  // Track the shadow of the highest ridge to the west under grazing light.
  for (let y = 0; y < size; y++) {
    let horizon = -Infinity;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      horizon = Math.max(elevations[i], horizon - metres * .115);
      const dx = (elevations[i + Math.min(4,size-1-x)] - elevations[i - Math.min(4,x)]) / (8*metres);
      const dy = (elevations[i + size*Math.min(4,size-1-y)] - elevations[i - size*Math.min(4,y)]) / (8*metres);
      const sun = limit(.42 + 2.4*dx + .65*dy, 1.1);
      lighting[i] = (site.name === "Moon" ? .29 : .19) + sun * Math.exp((elevations[i] - horizon) / 4);
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const sky = canvas.getContext('2d');
  const moon = site.name === 'Moon';
  const gradient = sky.createLinearGradient(0,0,0,height*.58);
  gradient.addColorStop(0,moon?'#030914':'#273d59');
  gradient.addColorStop(.58,moon?'#101e32':'#bf7965');
  gradient.addColorStop(1,moon?'#334764':'#ffd9a3');
  sky.fillStyle = gradient;
  sky.fillRect(0,0,width,height);
  if (moon) {
    for (let i=0;i<430;i++) {
      sky.fillStyle = 'rgba(219,238,255,'+(.15+Math.random()*.7)+')';
      const r = Math.random()*1.8;
      sky.fillRect(Math.random()*width,Math.random()*height*.66,r,r);
    }
  } else {
    const glow=sky.createRadialGradient(164,143,18,164,143,175);
    glow.addColorStop(0,'#ffedab');
    glow.addColorStop(.2,'#ffb95c99');
    glow.addColorStop(1,'#ff945100');
    sky.fillStyle=glow;
    sky.fillRect(0,0,width,height);
    sky.fillStyle='#fff9df';
    sky.beginPath();sky.arc(164,143,18,0,Math.PI*2);sky.fill();
  }
  site.flight = {elevations, lighting, sky:sky.getImageData(0,0,width,height).data,
    image:sky.createImageData(width,height), moon};
}

export function fly(site, camera, position, sample) {
  const {elevations,lighting,sky,image,moon} = site.flight;
  const [a,b] = site.route;
  const bearing = Math.atan2(b.y-a.y,b.x-a.x);
  const yaw = bearing + camera.turn;
  const dx = Math.cos(yaw), dy = Math.sin(yaw);
  const forwardX = Math.cos(bearing), forwardY = Math.sin(bearing);
  const startX=a.x*30, startY=a.y*30;
  const travelled=Math.min(position,site.length);
  const targetX=startX+travelled*forwardX, targetY=startY+travelled*forwardY;
  const eyeX=targetX-dx*camera.range, eyeY=targetY-dy*camera.range;
  const targetZ=sample(site.grid,targetX/30,targetY/30);
  const eyeZ=Math.max(targetZ+camera.range*.38,sample(site.grid,eyeX/30,eyeY/30)+camera.range*.24);
  const focal=540;
  const horizon=height*.64-(eyeZ-targetZ)*focal/camera.range;
  const data=image.data;
  data.set(sky);
  const haze=moon?[54,77,106]:[255,196,140];
  const light=moon?[187,207,234]:[246,169,99];
  const tint=moon?[93,233,255]:[255,204,89];
  // Cast one vertical slice per screen column, filling only newly visible ground.
  for(let col=0;col<width;col++){
    const side=(col-width/2)/focal;
    const vx=dx-dy*side, vy=dy+dx*side;
    let ceiling=height;
    for(let d=12;d<3300 && ceiling>0;d+=Math.max(1.4,d*.004)){
      const x=eyeX+d*vx, y=eyeY+d*vy;
      if(x<0||x>=1920||y<0||y>=1920) continue;
      const u=x/metres,v=y/metres;
      const idx=Math.floor(v)*size+Math.floor(u);
      const next=idx+(u<size-1?1:0);
      const row=v<size-1?size:0;
      const fx=u%1,fy=v%1;
      const z=(1-fy)*(elevations[idx]*(1-fx)+elevations[next]*fx)+
        fy*(elevations[idx+row]*(1-fx)+elevations[next+row]*fx);
      const top=Math.max(0,Math.round(horizon+(eyeZ-z)*focal/d));
      if(top>=ceiling)continue;
      const fog=1-Math.exp(-d/(moon?3900:1250));
      const along=(x-startX)*forwardX+(y-startY)*forwardY;
      const across=Math.abs((y-startY)*forwardX-(x-startX)*forwardY);
      const stripe=along>=0&&along<=site.length?limit(2.8-across*focal/d,1):0;
      const shade=lighting[idx];
      for(let j=top;j<ceiling;j++){
        const offset=4*(j*width+col);
        const grain=((Math.imul(idx+col,374761393)^Math.imul(j,668265263))>>>24)/255-.5;
        for(let c=0;c<3;c++){
          const ground=light[c]*(shade+grain*.06)*(1-fog)+haze[c]*fog;
          data[offset+c]=ground*(1-stripe)+stripe*tint[c];
        }
      }
      ceiling=top;
    }
  }
  const ctx=site.view.getContext('2d');
  ctx.putImageData(image,0,0);
  const cy=horizon+(eyeZ-targetZ)*focal/camera.range;
  ctx.lineWidth=3;
  ctx.strokeStyle=site.color;
  ctx.fillStyle='#ffffff';
  ctx.shadowColor=site.color;ctx.shadowBlur=12;
  ctx.beginPath();ctx.arc(width/2,cy,12,0,Math.PI*2);ctx.stroke();
  ctx.beginPath();ctx.arc(width/2,cy,5,0,Math.PI*2);ctx.fill();
  ctx.shadowBlur=0;
}

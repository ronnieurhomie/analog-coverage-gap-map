import {prepareFlight, fly} from './flight.js';
const lab = document.createElement('section');
lab.id = 'cross-section';
lab.hidden = true;
document.body.append(lab);
const sites = [
  {id:'m014', name:'Moon', source:'LOLA', color:'#86e1ff', base:[157,187,211]},
  {id:'g00094', name:'Morocco', source:'GLO-30', color:'#ffb16f', base:[212,155,107]}
];
lab.innerHTML = `<div class="studio">
<header><a href="#explore">← Moon map</a><span class="mono">NASA LOLA &nbsp; / &nbsp; COPERNICUS GLO-30</span></header>
<div class="tools"><div><h1>Across two worlds</h1><p id="hint">Drag across either landscape or tap twice to draw a route. Scrub the charts to follow both.</p></div>
<div class="modes"><button id="switch-view">Draw routes</button><button id="angle">Top view</button><button id="reset-lines">Reset routes</button></div></div>
<div class="split">${sites.map(s=>`<article>
<div class="readings"><h2>${s.name}</h2><span class="mono">${s.id} · 1.92 km wide</span></div>
<canvas class="flight-view" width="800" height="480" aria-label="Drag to orbit both terrains"></canvas>
<canvas class="terrain-view" aria-label="Draw a route on ${s.name}"></canvas>
<div class="readings"><span class="mono">HEIGHT FROM A</span><strong></strong></div>
<canvas class="profile" aria-label="${s.name} elevation change in metres along the route"></canvas>
</article>`).join('')}</div>
<div class="camera-tools"><label>Orbit <input type="range" min="-180" max="180" value="34" id="orbit"></label><label>Camera distance <input type="range" min="120" max="850" value="385" id="range"></label><button id="home-camera">Recenter</button></div>
<div class="playback"><button id="play">Play</button><input aria-label="Distance along both routes in metres" type="range" min="0" value="0" step="1"><output></output></div>
<p class="foot">Each square is 1.92 km across. Heights are interpolated from a 30 m grid. Both charts use identical axes, with zero at each starting point. <span id="scale-note">Relief exaggerated 2×.</span></p></div>`;
const find = q => lab.querySelector(q);
const slider = find('.playback input');
const camera={range:385,turn:34*Math.PI/180};
let flying=true;
const editHint=find('#hint').textContent;
function setView(value){
  flying=value;
  lab.classList.toggle('flying',value);
  find('#switch-view').textContent=value?'Draw routes':'Fly routes';
  find('#hint').textContent=value?'Drag either view to orbit both routes. Press Play to follow them at the same pace.':editHint;
  find('#scale-note').textContent=value?'Simulated light and skies. Terrain shown at true scale.':overhead?'Top view.':'Relief exaggerated 2×.';
  if(ready) seek(distance);
}
function adjustCamera(){
  camera.turn=Number(find('#orbit').value)*Math.PI/180;
  camera.range=Number(find('#range').value);
  if(ready)seek(distance);
}
find('#orbit').oninput=adjustCamera;
find('#range').oninput=adjustCamera;
find('#home-camera').onclick=()=>{
  find('#orbit').value=34;
  find('#range').value=385;
  adjustCamera();
};
find('#switch-view').onclick=()=>{pause();setView(!flying);};

let overhead=false, distance=0, frame=0, ready=false;
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const mix=(a,b,t)=>a+(b-a)*t;
function height(grid,x,y) {
  x=clamp(x-.5,0,63);
  y=clamp(y-.5,0,63);
  const i=Math.floor(x), j=Math.floor(y);
  const row=r=>mix(grid[r][i],grid[r][Math.min(63,i+1)],x-i);
  return mix(row(j),row(Math.min(63,j+1)),y-j);
}
function point(site,t) {
  const [a,b]=site.route;
  const x=mix(a.x,b.x,t), y=mix(a.y,b.y,t);
  return {x,y,z:height(site.grid,x,y)};
}

// Orthographic projection. Paint the surface back to front and keep its visible
// grid coordinates for picking, including where a nearer ridge hides a slope.
function project({x,y,z},site) {
  if(overhead) return [500+(x-32)*8,270+(y-32)*8];
  return [500+10*(x-y*.45-17.6),222+4.05*(y+x*.45-46.4)-(z-site.middle)*.605];
}
function landscape(site) {
  const ctx=site.layer.getContext('2d');
  ctx.clearRect(0,0,1000,540);
  const pixels=ctx.createImageData(1000,540);
  const data=pixels.data;
  const pick=site.pick=new Int32Array(540000).fill(-1);
  const grid=site.grid;
  const step=1/12;
  for(let j=0;j<=768;j++){
    const y=j*step;
    for(let i=0;i<=768;i++){
      const x=i*step,z=height(grid,x,y);
      const [u,v]=project({x,y,z},site).map(Math.round);
      const dx=(height(grid,x+1,y)-height(grid,x-1,y))/60;
      const dy=(height(grid,x,y+1)-height(grid,x,y-1))/60;
      const light=clamp(.85+dx*1.4+dy*1.55+(z-site.middle)/620,.26,1.32);
      const contour=Math.abs(z-20*Math.round(z/20))<.32;
      const shade=light*(contour?.68:1);
      const side=!overhead&&(j===768||i===768);
      const bottom=side?Math.round(222+4.05*(y+x*.45-46.4)+121):v+1;
      for(let row=v;row<=bottom;row++){
        for(let col=u;col<=u+1;col++){
          const index=row*1000+col;
          const value=row<=v+1?shade:((i===768?.29:.42)-.001*(row-v))*(row%12===0?.88:1);
          for(let c=0;c<3;c++) data[index*4+c]=site.base[c]*value;
          data[index*4+3]=255;
          pick[index]=row<=v+1?j*769+i:-1;
        }
      }
    }
  }
  ctx.putImageData(pixels,0,0);
}
function drawSurface(site) {
  const ctx=site.canvas.getContext('2d');
  ctx.clearRect(0,0,1000,540);
  ctx.drawImage(site.layer,0,0);
  ctx.beginPath();
  site.points.forEach(p=>ctx.lineTo(...project(p,site)));
  ctx.strokeStyle='#071017aa';ctx.lineWidth=10;ctx.stroke();
  ctx.strokeStyle=site.color;ctx.lineWidth=5;ctx.stroke();
  function dot(t,label) {
    const [x,y]=project(point(site,t),site);
    ctx.beginPath();ctx.arc(x,y,label?22:10,0,2*Math.PI);
    ctx.fillStyle=label?'#0b1117':'white';ctx.fill();
    ctx.lineWidth=4;ctx.strokeStyle=label?site.color:'#10151a';ctx.stroke();
    if(label){
      ctx.font='bold 29px Inter';ctx.textAlign='center';ctx.fillStyle='white';
      ctx.fillText(label,x,y+10);
    }
  }
  dot(0,'A');if(site.length>0)dot(1,'B');
  if(distance<=site.length)dot(distance/(site.length||1),'');
}
let maxDistance,low,high;
function chart(site) {
  const canvas=site.chart, width=canvas.clientWidth,h=canvas.clientHeight;
  canvas.width=width*2;canvas.height=h*2;
  const ctx=canvas.getContext('2d');ctx.scale(2,2);
  const x=d=>38+(width-45)*d/maxDistance;
  const y=z=>13+(h-38)*(high-z)/(high-low);
  ctx.font='11px monospace';ctx.fillStyle='#afbbc3';
  for(const z of [low,0,high]){
    ctx.strokeStyle=z===0?'#82909a':'#ffffff25';
    ctx.beginPath();ctx.moveTo(38,y(z));ctx.lineTo(width-7,y(z));ctx.stroke();
    if(!z||Math.abs(y(z)-y(0))>12)ctx.fillText(z,1,y(z)+4);
  }
  ctx.fillText('0',38,h-6);ctx.textAlign='right';ctx.fillText(maxDistance+' m',width-7,h-6);
  const baseline=site.points[0].z;
  ctx.beginPath();
  site.points.forEach((p,i)=>ctx.lineTo(x(site.length*i/128),y(p.z-baseline)));
  ctx.strokeStyle=site.color;ctx.lineWidth=2;ctx.stroke();
  ctx.lineTo(x(site.length),h-25);ctx.lineTo(38,h-25);
  const fill=ctx.createLinearGradient(0,10,0,h);
  fill.addColorStop(0,site.color+'66');fill.addColorStop(1,site.color+'03');
  ctx.fillStyle=fill;ctx.fill();
  const z=point(site,Math.min(1,distance/(site.length||1))).z-baseline;
  site.readout.textContent=distance>site.length?'Past B':(z>0?'+':'')+z.toFixed(1)+' m';
  ctx.strokeStyle='#ffffff99';ctx.lineWidth=1;ctx.beginPath();
  ctx.moveTo(x(distance),10);ctx.lineTo(x(distance),h-25);ctx.stroke();
  if(distance<=site.length){
    ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(x(distance),y(z),4,0,Math.PI*2);ctx.fill();
  }
}
function seek(d) {
  distance=clamp(d,0,+slider.max);
  slider.value=distance;
  find('output').textContent=Math.round(distance)+' / '+slider.max+' m';
  for(const s of sites){
    if(flying) fly(s,camera,distance,height);
    else drawSurface(s);
    chart(s);
  }
}
function calculate() {
  for(const site of sites){
    const [a,b]=site.route;
    site.length=Math.hypot(a.x-b.x,a.y-b.y)*30;
    site.points=Array.from({length:129},(_,i)=>point(site,i/128));
  }
  const heights=sites.flatMap(s=>s.points.map(p=>p.z-s.points[0].z));
  low=Math.min(-20,20*Math.floor(Math.min(...heights)/20));
  high=Math.max(20,20*Math.ceil(Math.max(...heights)/20));
  slider.max=Math.floor(Math.max(...sites.map(s=>s.length)));
  maxDistance=Math.max(100,100*Math.ceil(+slider.max/100));
  seek(distance);
}
function pause(){
  cancelAnimationFrame(frame);frame=0;find('#play').textContent='Play';
}
function reset(){
  pause();
  for(const site of sites){
    site.pending=null;
    site.route=[{x:7,y:49},{x:57,y:15}];
  }
  distance=790;calculate();
}
function bind(site,index){
  const article=lab.querySelectorAll('article')[index];
  site.view=article.querySelector('.flight-view');
  prepareFlight(site,height);
  let orbitStart;
  site.view.onpointerdown=e=>{
    site.view.setPointerCapture(e.pointerId);
    orbitStart={x:e.clientX,angle:Number(find('#orbit').value)};
  };
  site.view.onpointermove=e=>{
    if(!site.view.hasPointerCapture(e.pointerId))return;
    const rotation=orbitStart.angle+270*(e.clientX-orbitStart.x)/site.view.clientWidth;
    find('#orbit').value=((rotation+540)%360)-180;
    adjustCamera();
  };
  site.canvas=article.querySelector('.terrain-view');
  site.chart=article.querySelector('.profile');
  site.readout=article.querySelector('strong');
  site.layer=document.createElement('canvas');
  for(const c of [site.layer,site.canvas]){c.width=1000;c.height=540;}
  site.middle=(Math.min(...site.grid.flat())+Math.max(...site.grid.flat()))/2;
  landscape(site);
  function pick(e){
    const r=site.canvas.getBoundingClientRect();
    const u=Math.floor((e.clientX-r.left)*1000/r.width);
    const v=Math.floor((e.clientY-r.top)*540/r.height);
    if(u<0||u>=1000||v<0||v>=540)return;
    const id=site.pick[v*1000+u];
    if(id>=0)return {x:(id%769)/12,y:Math.floor(id/769)/12};
  }
  let drag;
  site.canvas.onpointerdown=e=>{
    const p=pick(e);
    if(!p||drag||e.button!==0)return;
    pause();site.canvas.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,old:site.route};
    site.route=[site.pending||p,p];distance=0;calculate();
  };
  site.canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    const p=pick(e);
    if(p){site.route[1]=p;calculate();}
  };
  site.canvas.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return;
    site.route[1]=pick(e)||site.route[1];
    const [a,b]=site.route;
    site.pending=Math.hypot(a.x-b.x,a.y-b.y)<1?a:null;
    drag=null;calculate();
  };
  site.canvas.onpointercancel=()=>{
    if(drag){site.route=drag.old;drag=null;calculate();}
  };
  function scrub(e){
    pause();
    seek((e.clientX-site.chart.getBoundingClientRect().left-38)*maxDistance/(site.chart.clientWidth-45));
  }
  site.chart.onpointerdown=e=>{site.chart.setPointerCapture(e.pointerId);scrub(e);};
  site.chart.onpointermove=e=>{if(site.chart.hasPointerCapture(e.pointerId))scrub(e);};
}
find('#reset-lines').onclick=reset;
find('#angle').onclick=()=>{
  overhead=!overhead;
  lab.classList.toggle('overhead',overhead);
  find('#angle').textContent=overhead?'3D view':'Top view';
  find('#scale-note').textContent=overhead?'Top view.':'Relief exaggerated 2×.';
  sites.forEach(landscape);seek(distance);
};
slider.oninput=()=>{pause();seek(+slider.value);};
find('#play').onclick=()=>{
  if(frame)return pause();
  if(distance>=+slider.max)seek(0);
  find('#play').textContent='Pause';
  let last=performance.now();
  function tick(now){
    seek(distance+(now-last)*.085);last=now;
    if(distance>=+slider.max)pause();
    else frame=requestAnimationFrame(tick);
  }
  frame=requestAnimationFrame(tick);
};
async function show(){
  const open=location.hash==='#cross-section';
  document.body.classList.toggle('in-lab',open);
  lab.hidden=!open;
  if(!open){
    pause();
    if(location.hash==='#explore')document.querySelector('#explore').scrollIntoView();
    return;
  }
  window.scrollTo({top:0,behavior:'instant'});
  if(ready)return seek(distance);
  try{
    const grids=await fetch('data/showcase-heights.json').then(r=>r.json());
    sites.forEach((site,i)=>{site.grid=grids[site.id];bind(site,i);});
    setView(true);
    ready=true;
    reset();
    if (new URLSearchParams(location.search).get('reverse') === 'morocco') {
      sites[1].route.reverse();
      calculate();
    }
  }catch{
    lab.innerHTML='<p>Unable to load elevation grids. <a href="#explore">Return to the map</a></p>';
  }
}
window.addEventListener('resize',()=>{if(ready&&!lab.hidden)seek(distance);});
window.addEventListener('hashchange',show);
show();

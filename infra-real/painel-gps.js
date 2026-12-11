const $=id=>document.getElementById(id);
const pages={motorista:'motorista.html',proprietario:'proprietario.html',fiscal:'fiscal.html',operacao:'operacao.html',presidente:'presidente.html',tv:'painel-tv.html'};
const statuses={
  'em-movimento':['Em movimento','#105f42'],parado:['Parado','#155395'],atrasado:['Atrasado','#a32e37'],
  'sem-sinal':['Sem sinal','#5b5565'],indisponivel:['Indisponível','#7b4013'],
  'fora-de-turno':['Fora de turno','#48596d'],'velocidade-indisponivel':['Velocidade indisponível','#554484'],
};
let token='', role='', stream, fleet=[], selected='';
const pollMs=Number(document.body.dataset.poll);
function pixel(p,z){
  const n=256*2**z, a=Math.sin(Math.max(-85,Math.min(85,p.lat))*Math.PI/180);
  return [(p.lon+180)/360*n,(.5-Math.log((1+a)/(1-a))/(4*Math.PI))*n];
}
function renderMap(rows){
  const map=$('mapa');map.replaceChildren();
  const points=rows.filter(row=>row.position);
  if(!points.length){map.textContent='Nenhuma posição conhecida neste acesso.';return;}
  const z=14,[x,y]=pixel((points.find(row=>row.vehicle===selected)||points[0]).position,z);
  const left=x-map.clientWidth/2,top=y-map.clientHeight/2;
  if($('tiles').checked){
    for(let i=Math.floor(left/256);i<=Math.floor((left+map.clientWidth)/256);i++)
      for(let j=Math.floor(top/256);j<=Math.floor((top+map.clientHeight)/256);j++){
        if(i<0||i>=2**z||j<0||j>=2**z)continue;
        const image=new Image(256,256);
        image.alt='';image.style.cssText=`position:absolute;left:${i*256-left}px;top:${j*256-top}px`;
        image.src=`https://tile.openstreetmap.org/${z}/${i}/${j}.png`;
        map.append(image);
      }
  }
  for(const row of points){
    const [px,py]=pixel(row.position,z);
    const marker=document.createElement('button');
    marker.type='button';marker.className='btn sm';marker.textContent=row.vehicle;
    marker.title=statuses[row.status][0];
    marker.style.cssText=`position:absolute;left:${px-left}px;top:${py-top}px;transform:translate(-50%,-50%);background:${statuses[row.status][1]}`;
    marker.onclick=()=>{selected=row.vehicle;render();};
    map.append(marker);
  }
}
function render(){
  const busca=$('busca').value.trim().toLowerCase();
  const rows=fleet.filter(row=>row.vehicle.toLowerCase().includes(busca));
  renderMap(rows);$('lista').replaceChildren();
  const hour=t=>t?new Date(t).toLocaleTimeString('pt-BR'):'—';
  for(const row of rows){
    const item=document.createElement('article'), title=document.createElement('button'), detail=document.createElement('p');
    const p=row.position, [status,color]=statuses[row.status];
    title.className='btn sm';title.type='button';title.style.background=color;
    title.textContent=row.vehicle+' · '+status;title.onclick=()=>{selected=row.vehicle;renderMap(rows);};
    const velocidade=p?.fresh && p.accuracy<=50 && p.speed!=null?Math.round(p.speed*3.6)+' km/h':'—';
    const qualidade=p?p.accuracy<=15?'boa':p.accuracy<=50?'regular':'baixa':'—';
    const tempo=row.tripStart?Math.max(0,Math.floor(((row.tripEnd||Date.now())-row.tripStart)/60000))+' min de percurso':'—';
    detail.textContent=[
      'Motorista: '+(row.driver||'—'),'Sentido: '+(row.direction||'—'),
      'Última localização: '+(p?`${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`:'—'),
      'Atualização: '+hour(p?.captured),'Sinal: '+(p?.fresh?qualidade:p?'posição antiga':'—'),
      'Velocidade: '+velocidade,'Tempo: '+tempo,'Chegada programada: '+hour(row.expected),
    ].join(' · ');
    item.append(title,detail);
    if(row.shift&&role==='operacao'&&!row.tripEnd){
      const trip=document.createElement('button');trip.className='btn ghost sm';
      trip.textContent=row.tripStart?'Concluir percurso':'Registrar partida';
      trip.onclick=async()=>{
        try{await api('/viagem',{id:row.shift,action:row.tripStart?'concluir':'iniciar'});}
        catch(error){$('estado').textContent=error.message;}
      };
      item.append(trip);
    }
    if(row.shift&&['proprietario','operacao'].includes(role)){
      const end=document.createElement('button');end.className='btn ghost sm';end.textContent='Encerrar turno';
      end.onclick=async()=>{
        if(!confirm('Encerrar este turno agora?'))return;
        try{await api('/turnos/encerrar',{id:row.shift});}
        catch(error){$('estado').textContent=error.message;}
      };
      item.append(end);
    }
    $('lista').append(item);
  }
  if(!rows.length)$('lista').textContent='Nenhum veículo neste filtro.';
}
async function api(path,data){
  const r=await fetch(path,{method:data?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined,cache:'no-store'});
  const value=await r.json();
  if(!r.ok)throw Error(value.error);
  return value;
}
async function watch(signal){
  while(!signal.aborted){
    try{
      const r=await fetch('/stream?frota=1',{headers:{Authorization:'Bearer '+token},signal,cache:'no-store'});
      if(r.status===401){await sair();$('loginStatus').textContent='Sessão encerrada.';return;}
      if(!r.ok)throw Error('Fluxo indisponível');
      $('estado').textContent='Conectado · posições recebidas do backend';
      const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer='';
      for(;;){
        const item=await reader.read();if(item.done)break;
        buffer+=item.value;let end;
        while((end=buffer.indexOf('\n\n'))>=0){
          const event=buffer.slice(0,end);buffer=buffer.slice(end+2);
          if(event.startsWith('data: ')){fleet=JSON.parse(event.slice(6));render();}
        }
      }
    }catch(error){if(signal.aborted)return;}
    $('estado').textContent='Conexão interrompida · aguardando reconexão';
    fleet=fleet.map(row=>({...row,status:row.shift?'sem-sinal':row.status,position:row.position&&{...row.position,fresh:false}}));
    render();await new Promise(resolve=>setTimeout(resolve,3000));
  }
}
async function poll(signal){
  let iter=0;
  while(!signal.aborted){
    try{
      const r=await fetch('/frota',{headers:{Authorization:'Bearer '+token},signal,cache:'no-store'});
      if(r.status===401){await sair();$('loginStatus').textContent='Sessão encerrada.';return;}
      if(!r.ok)throw Error('Consulta indisponível');
      fleet=await r.json();
      $('estado').textContent='Conectado · GPS atualizado a cada '+pollMs/1000+' segundos';
      render();
      if(['operacao','presidente'].includes(role)&&iter++%4===0){
        const q=await api('/cotas');
        const uso=q.veiculos.map(v=>v.vehicle+' '+v.samples+'/'+q.limitePorVeiculo).join(' · ');
        const alerta=q.veiculos.some(v=>v.samples>=q.limitePorVeiculo*.8);
        $('cotas').textContent=(alerta?'Atenção · ':'')+'Amostras recebidas hoje (UTC) · '+(uso||'Sem veículos')+' · retenção de '+q.retencaoHoras+' h';
        $('cotas').hidden=false;
      }
    }catch(error){
      if(signal.aborted)return;
      $('estado').textContent='Atualização indisponível · aguardando nova consulta';
      fleet=fleet.map(row=>({...row,status:row.shift?'sem-sinal':row.status,position:row.position&&{...row.position,fresh:false}}));
      render();
    }
    await new Promise(resolve=>setTimeout(resolve,pollMs));
  }
}
async function sair(){
  stream?.abort();
  const logout=token?api('/logout',{}).catch(()=>{}):Promise.resolve();
  token='';role='';fleet=[];$('painelReal').hidden=true;$('acessoReal').hidden=false;
  history.replaceState(null,'','/');await logout;
}
$('login').onsubmit=async e=>{
  e.preventDefault();const data=new FormData(e.currentTarget);e.currentTarget.elements.password.value='';
  try{
    const result=await api('/login',{name:data.get('name'),password:data.get('password')});
    const requested=document.body.dataset.role;
    token=result.token;role=result.role;
    if(requested&&requested!==role){await sair();throw Error('Este acesso é reservado a outro perfil. Entre pelo endereço principal.');}
    $('acessoReal').hidden=true;$('painelReal').hidden=false;
    $('painelReal').querySelector('h1').textContent={motorista:'Minha escala',proprietario:'Meus veículos',fiscal:'Fiscalização',operacao:'Operação',presidente:'Painel presidencial',tv:'Central de monitoramento TV'}[role];
    $('escala').hidden=role!=='proprietario';$('telaCheia').hidden=role!=='tv';
    history.replaceState(null,'','/'+pages[role]);
    stream=new AbortController();
    if(pollMs>0)poll(stream.signal);else watch(stream.signal);
  }catch(error){$('loginStatus').textContent=error.message;}
};
$('escala').onsubmit=async e=>{
  e.preventDefault();const f=new FormData(e.currentTarget);
  const time=name=>f.get(name)?+new Date(f.get(name)):null;
  const number=name=>f.get(name)===''?null:Number(f.get(name));
  try{
    await api('/turnos',{vehicle:f.get('vehicle'),driver:f.get('driver'),direction:f.get('direction'),
      start:time('start'),end:time('end'),expected:time('expected'),nearLat:number('nearLat'),nearLon:number('nearLon')});
    $('resultado').textContent='Turno autorizado.';
  }catch(error){$('resultado').textContent=error.message;}
};
$('sair').onclick=sair;$('tiles').onchange=render;$('busca').oninput=render;
$('telaCheia').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
addEventListener('resize',render);

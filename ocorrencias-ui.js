(function(){
  const tipos={
    // CMD005-C: cores alinhadas à legenda do mapa (vermelho = pane ou
    // ocorrência crítica, amarelo = congestionamento).
    quebra:["Carro quebrou","⚒","#b91c1c"], congestionamento:["Congestionamento","≋","#ca8a04"],
    acidente:["Acidente na via","!","#b91c1c"], outra:["Outra ocorrência","+","#534075"],
  };
  const localKey="coop_ocorrencias_demo_cmd005";
  const nome=k=>tipos[k]?.[0]||"Ocorrência";
  const ler=()=>{try{return JSON.parse(localStorage.getItem(localKey))||[];}catch{return [];}};
  let ativos=[], audio, visto=new Set(), primeira=true;
  let real=false;
  window.OcorrenciasMapa={
    porVeiculo(prefixo,origem){
      if((origem==="gps")!==real)return null;
      const o=ativos.find(x=>x.vehicle===prefixo);
      if(!o||!tipos[o.kind])return null;
      const [rotulo,simbolo,cor]=tipos[o.kind];
      return {rotulo,simbolo,cor,kind:o.kind};
    },
  };
  function iniciar(){
    real=Boolean(window.GPSReal?.ativo());
    const perfil=real?GPSReal.papel():null;
    const motorista=perfil==="motorista"||(!real&&window.getUser?.()?.tipo==="Motorista");
    const gerencia=real?["operacao","fiscal"].includes(perfil):!motorista;
    const card=document.createElement("details");
    card.className="coop-ocorrencias";
    card.innerHTML=`<summary>Ocorrências <span data-contagem></span></summary>
      <div class="coop-ocorrencias-painel">
      <p class="hint">${real?"Piloto GPS real · acesso autenticado":"Demonstração · dados locais e fictícios"}</p>
      <button type="button" class="btn ghost sm" data-audio>Ativar som</button>
      <form data-filtros>
        <label>Prefixo <input class="input" name="veiculo" type="search"></label>
        <label>Trecho <select class="input" name="sentido"><option value="">Todos</option><option value="ida">Ida</option><option value="volta">Volta</option></select></label>
        <label>De <input class="input" name="de" type="date"></label>
        <label>Até <input class="input" name="ate" type="date"></label>
        <button class="btn sm">Consultar</button><button type="button" class="btn ghost sm" data-csv>Exportar CSV</button>
      </form><div data-avisos role="status" aria-live="polite"></div><div data-lista></div>
      ${motorista?'<p class="hint">Use somente com o veículo parado em segurança.</p><label>Observação (opcional)<textarea class="input" data-nota maxlength="240"></textarea></label><div data-botoes></div>':""}
      </div>`;
    // CMD005-E: onde a página reserva um lugar (abaixo do mapa, ou na barra
    // do painel TV), as Ocorrências ficam ali, no fluxo da página, em vez de
    // flutuar fixas por cima do mapa. Sem lugar reservado, mantém o botão
    // fixo no canto (telas sem mapa: Fiscal e Motorista).
    const local=document.querySelector("[data-ocorrencias-local]");
    if(local){card.classList.add("em-linha");local.append(card);}
    else document.body.append(card);
    const q=s=>card.querySelector(s), aviso=q("[data-avisos]"), form=q("[data-filtros]");
    const formatar=t=>t?new Date(t).toLocaleString("pt-BR"):"—";
    let filtradas=[], executando=false;
    function bip(){
      if(!audio||audio.state!=="running")return;
      const o=audio.createOscillator(),g=audio.createGain();
      o.frequency.value=655;g.gain.value=.045;o.connect(g);g.connect(audio.destination);
      o.start();o.stop(audio.currentTime+.22);
    }
    q("[data-audio]").onclick=async e=>{
      const botao=e.currentTarget;
      try{audio ||= new AudioContext();await audio.resume();botao.textContent="Som ativado";bip();}
      catch{aviso.textContent="Som indisponível neste navegador.";}
    };
    function render(rows){
      const novos=rows.filter(o=>!o.resolved&&!visto.has(o.id));
      if(!primeira&&novos.length){bip();aviso.textContent="Nova ocorrência: "+nome(novos[0].kind);}
      rows.forEach(o=>visto.add(o.id));primeira=false;
      ativos=rows.filter(o=>!o.resolved&&o.vehicle);
      document.dispatchEvent(new Event("coop-ocorrencias-atualizadas"));
      q("[data-contagem]").textContent=ativos.length?"("+ativos.length+" ativas)":"";
      const lista=q("[data-lista]");lista.replaceChildren();
      for(const o of filtradas){
        const item=document.createElement("article"), titulo=document.createElement("strong"), detalhe=document.createElement("p");
        titulo.textContent=(o.vehicle?o.vehicle+" · ":"")+nome(o.kind);
        item.className="coop-ocorrencia-item";item.style.borderLeftColor=tipos[o.kind]?.[2]||"#44536b";
        detalhe.textContent=[formatar(o.captured),o.direction||"Trecho não informado",o.driver,o.note,
          o.kind==="congestionamento"?(o.confirmations?"Confirmada por outro veículo":"Relato individual"):null,
          o.resolved?`Normalizada às ${formatar(o.resolved)} · ${Math.max(0,Math.round((o.resolved-o.captured)/60000))} min · ${o.resolvedBy||"—"} · ${o.resolution||"—"}`:"Em aberto",
          o.review?"Atraso sujeito à revisão fiscal":null].filter(Boolean).join(" · ");
        item.append(titulo,detalhe);
        if(!o.resolved&&(gerencia||motorista&&!o.compartilhada)){
          const btn=document.createElement("button");btn.type="button";btn.className="btn ghost sm";btn.textContent="Informar normalização";
          btn.onclick=async()=>{
            const note=prompt("Justificativa da normalização (opcional):");if(note===null)return;
            try{
              if(real)await GPSReal.chamar("/ocorrencias/normalizar",{id:o.id,key:crypto.randomUUID(),captured:Date.now(),note});
              else localStorage.setItem(localKey,JSON.stringify(ler().map(x=>x.id===o.id?{...x,resolved:Date.now(),resolvedBy:"Demonstração",resolution:note}:x)));
              await atualizar();
            }catch(err){aviso.textContent=err.message;}
          };
          item.append(btn);
        }
        if(motorista&&o.compartilhada&&!o.confirmed){
          const btn=document.createElement("button");btn.type="button";btn.className="btn ghost sm";btn.textContent="Confirmar congestionamento";
          btn.onclick=async()=>{if(!confirm("Confirme apenas se estiver parado em segurança."))return;
            try{await GPSReal.chamar("/ocorrencias/confirmar",{id:o.id});await atualizar();}catch(err){aviso.textContent=err.message;}
          };item.append(btn);
        }
        lista.append(item);
      }
      if(!filtradas.length)lista.textContent="Nenhuma ocorrência no período.";
    }
    async function atualizar(){
      if(executando)return;
      executando=true;
      try{
        const f=new FormData(form),de=f.get("de")?+new Date(f.get("de")+"T00:00:00"):Date.now()-7*86400000;
        const ate=f.get("ate")?+new Date(f.get("ate")+"T00:00:00")+86400000:Date.now()+1;
        const prefixo=f.get("veiculo").trim(),sentido=f.get("sentido");
        const rows=real?await GPSReal.chamar("/ocorrencias")
          :ler().sort((a,b)=>b.captured-a.captured);
        if(real&&(f.get("de")||f.get("ate")||prefixo||sentido)){
          const params=new URLSearchParams({de:String(de),ate:String(ate),veiculo:prefixo,sentido});
          filtradas=await GPSReal.chamar("/ocorrencias?"+params);
        }else{
          filtradas=rows.filter(o=>o.captured>=de&&o.captured<ate&&(!prefixo||o.vehicle===prefixo)&&(!sentido||o.direction===sentido));
        }
        render(rows);
      }catch(e){aviso.textContent=e.message;}
      finally{executando=false;}
    }
    form.onsubmit=e=>{e.preventDefault();atualizar();};
    q("[data-csv]").onclick=()=>{
      const cell=v=>'"'+String(v??"").replace(/^[=+\-@]/,"'$&").replaceAll('"','""')+'"';
      const csv=[["Veículo","Motorista","Trecho","Tipo","Relato","Normalização","Responsável","Justificativa"],
        ...filtradas.map(o=>[o.vehicle,o.driver,o.direction,nome(o.kind),formatar(o.captured),formatar(o.resolved),o.resolvedBy,o.resolution])]
        .map(row=>row.map(cell).join(";")).join("\r\n");
      const href=URL.createObjectURL(new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"}));
      const a=document.createElement("a");a.href=href;a.download="ocorrencias.csv";a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
    };
    if(motorista)for(const [kind,[label]] of Object.entries(tipos)){
      const btn=document.createElement("button");btn.type="button";btn.className="btn";btn.textContent=label;
      btn.onclick=async()=>{
        if(!confirm("Confirme apenas se estiver parado em segurança."))return;
        try{
          const captured=Date.now(),id=crypto.randomUUID(),note=q("[data-nota]").value.trim();
          if(real){const turno=await GPSReal.chamar("/turno");if(!turno)throw Error("Nenhum turno ativo.");
            await GPSReal.chamar("/ocorrencias",{id,kind,shift:turno.id,captured,note});
          }else{
            const user=getUser(),sessao=await Sessoes.ativaDoMotorista(user.id);
            if(!sessao)throw Error("Assuma um veículo de demonstração primeiro.");
            const v=await DB.get("veiculos",sessao.veiculoId);
            localStorage.setItem(localKey,JSON.stringify([...ler(),{id,kind,vehicle:v.prefixo,driver:user.nome,captured,note,review:true}]));
          }
          q("[data-nota]").value="";aviso.textContent="Ocorrência registrada.";await atualizar();
        }catch(err){aviso.textContent=err.message;}
      };q("[data-botoes]").append(btn);
    }
    atualizar();
    if(real)setInterval(atualizar,20000);
    else addEventListener("storage",e=>{if(e.key===localKey)atualizar();});
  }
  addEventListener("DOMContentLoaded",iniciar);
})();

import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { loadBrowserScript } from "./load-browser-script.mjs";

function ambiente(){
  const dados=new Map();
  const localStorage={getItem:k=>dados.get(k),setItem:(k,v)=>dados.set(k,v)};
  const COOP={COL:"cmd004_",ROTA_PADRAO:"rota",PRIMEIRA_SAIDA:"05:00",INTERVALO_MIN:10,INTERVALO_PARADA_MIN:20};
  const ctx=loadBrowserScript(fileURLToPath(new URL("../db.js",import.meta.url)),{COOP,localStorage});
  vm.runInContext(fs.readFileSync(new URL("../modalidade.js",import.meta.url),"utf8"),ctx);
  return ctx;
}

test("troca entre veículos preserva origem na recusa e encerra/abre juntos quando aceita",async()=>{
  const {DB,Sessoes}=ambiente();
  for(const id of ["v1","v30"]) await DB.put("veiculos",{id,situacao:"Ativo"});
  for(const [veiculoId,motoristaId] of [["v1","carlos"],["v30","carlos"],["v30","marcos"]])
    await DB.put("autorizacoesMotorista",{veiculoId,motoristaId,status:"ativo"});
  await Sessoes.assumir("v1","carlos");
  await Sessoes.assumir("v30","marcos");
  await assert.rejects(Sessoes.trocarVeiculo("v1","v30","carlos"),/já está em condução/);
  assert.equal((await Sessoes.ativaDoMotorista("carlos")).veiculoId,"v1");
  await Sessoes.encerrar("v30","marcos");
  await Sessoes.trocarVeiculo("v1","v30","carlos");
  assert.equal(await Sessoes.ativaPara("v1"),null);
  assert.equal((await Sessoes.ativaDoMotorista("carlos")).veiculoId,"v30");
});

test("17:26 é a base da previsão, sem reescrever horário programado",()=>{
  const {FILA}=ambiente();
  const row={paradas:[{previsto:"05:00",real:"17:26"},{previsto:"06:00"}]};
  assert.equal(FILA.previsao(row,1),"18:26");
  assert.equal(row.paradas[1].previsto,"06:00");
});

test("liberação em alta demanda observa fila e capacidade, sem registrar partida",async()=>{
  const {DB,FILA,Modalidade,T}=ambiente();
  const data=T.today();
  await DB.put("veiculos",{id:"v1",capacidade:8});
  await DB.put("veiculos",{id:"v2",capacidade:8});
  const row=id=>({id,veiculoId:id,filaPosicao:Number(id.slice(1)),paradas:[{previsto:"06:00"},{previsto:"06:20"}]});
  await DB.setAll(FILA.colFila(data),[row("v1"),row("v2")]);
  await Modalidade.set(data,"Alta demanda");
  assert.match((await Modalidade.autorizarLotacao(data,"v2","op",8)).erro,/fila/);
  assert.match((await Modalidade.autorizarLotacao(data,"v1","op",9)).erro,/capacidade/);
  assert.equal((await Modalidade.autorizarLotacao(data,"v1","op",8)).ok,true);
  assert.equal((await FILA.get(data))[0].paradas[0].real,undefined);
  assert.equal((await Modalidade.indicadores(data)).viagensConcluidas,0);
  assert.match((await Modalidade.iniciarViagem(data,"v1","mot")).erro,/Assuma/);
});

test("baixa idempotente, estorno com histórico e novo pagamento",async()=>{
  const {DB,Caixa}=ambiente();
  await DB.put("cobrancas",{id:"c",valor:200,situacao:"Em aberto",tipo:"Mensalidade"});
  assert.equal(await Caixa.pagamento("c"),true);
  assert.equal(await Caixa.pagamento("c"),false);
  await assert.rejects(Caixa.pagamento("c",{reabrir:true}),/justificativa/);
  await Caixa.pagamento("c",{reabrir:true,motivo:"Registro duplicado no recibo"});
  assert.equal(Caixa.resumo(await DB.all("financeiro")).saldo,0);
  await Caixa.pagamento("c");
  assert.equal(Caixa.resumo(await DB.all("financeiro")).saldo,200);
  assert.equal((await DB.get("cobrancas","c")).historico.length,3);
});

test("saldo anterior atravessa o exercício e futuros ou pendentes ficam fora do caixa",()=>{
  const {Caixa}=ambiente();
  const movimentos=[
    {valor:100,data:"2026-12-31"},{valor:-20,data:"2027-01-01"},
    {valor:40,data:"2027-01-02",status:"Pendente"},{valor:80,data:"2027-12-31"},
  ];
  const resumo=Caixa.resumo(movimentos,"2027-01-01","2027-12-31","2027-01-02");
  assert.equal(resumo.saldoInicial,100);
  assert.equal(resumo.saldo,80);
  assert.equal(resumo.pendentes,40);
});

test("fechamento anual preserva saldo e rejeita alterações retroativas",async()=>{
  const {DB,Caixa}=ambiente();
  await DB.put("financeiro",{valor:250,data:"2025-12-31"});
  await DB.put("financeiro",{valor:-35,data:"2026-06-01"});
  const fechamento=await Caixa.fecharExercicio("2026","admin","2027-01-01");
  assert.equal(fechamento.saldoInicial,250);
  assert.equal(fechamento.saldo,215);
  assert.equal((await Caixa.fecharExercicio("2026","admin","2027-01-01")).fechadoEm,fechamento.fechadoEm);
  await assert.rejects(Caixa.exigirExercicioAberto("2026-12-01"),/encerrado/);
  await Caixa.exigirExercicioAberto("2027-01-01");
});

test("veículo alterna ida e volta e preserva a parada de fiscalização",async()=>{
  const {DB,FILA,T}=ambiente();
  const data=T.today(), ids=["origem","meio","fiscal","destino"];
  await DB.put("rotas",{id:"rota",paradas:ids.map((id,i)=>({id,nome:id,ordem:i+1}))});
  await DB.put("veiculos",{id:"v1",situacao:"Ativo",escalaDias:[T.weekday(data)]});
  const [ida]=await FILA.build(data,"rota");
  for(const p of ida.paradas) p.real=p.previsto;
  await FILA.saveRow(data,ida);
  await FILA.retornarAFila(data,"v1",{nowMin:500});
  const [volta]=await FILA.build(data,"rota");
  assert.equal(volta.sentido,"volta");
  assert.equal(volta.paradas[0].parada,"destino");
  assert.equal(volta.paradas[FILA.indiceFiscal(volta)].parada,"fiscal");
  assert.equal(volta.historicoViagens[0].sentido,"ida");
  for(const p of volta.paradas) p.real=p.previsto;
  await FILA.saveRow(data,volta);
  const proxima=await FILA.retornarAFila(data,"v1",{nowMin:600});
  assert.equal(proxima.sentido,"ida");
  assert.equal(proxima.paradas[0].parada,"origem");
  assert.equal(proxima.historicoViagens[1].sentido,"volta");
});

test("operação demonstrativa com 30 cadastrados, 28 ativos e três viagens por veículo",async()=>{
  const ctx=ambiente(), {DB,FILA,Modalidade,T}=ctx;
  ctx.COOP.ROTA_PADRAO="rota_candeias_madre";
  const data="2026-12-11";
  await ctx.seedIfEmpty();
  const veiculos=await DB.all("veiculos");
  assert.equal(veiculos.length,30);
  assert.equal(veiculos.filter(v=>v.situacao==="Ativo").length,28);
  assert.equal(veiculos.filter(v=>v.situacao!=="Ativo").length,2);
  const fila=await FILA.build(data,ctx.COOP.ROTA_PADRAO);
  assert.equal(fila.length,28);
  T.now=()=>280;
  assert.match((await Modalidade.autorizarLotacao(data,fila[0].veiculoId,"op",null)).erro,/justificativa/);
  assert.equal((await Modalidade.autorizarLotacao(data,fila[0].veiculoId,"op",null,"Conexão operacional")).ok,true);
  await Modalidade.set(data,"Alta demanda");
  const capacidade=veiculos.find(v=>v.id===fila[0].veiculoId).capacidade;
  assert.match((await Modalidade.autorizarLotacao(data,fila[1].veiculoId,"op",capacidade)).erro,/fila/);
  assert.equal((await Modalidade.autorizarLotacao(data,fila[0].veiculoId,"op",capacidade)).ok,true);
  const primeiro=fila[0].veiculoId;
  await FILA.aplicarPenalidade(data,primeiro,10);
  assert.equal((await FILA.get(data)).find(f=>f.veiculoId===primeiro).filaPosicao,11);
  for(let rodada=0;rodada<3;rodada++){
    const filas=await FILA.get(data);
    for(const f of filas){
      for(const p of f.paradas)p.real=p.previsto;
      await FILA.saveRow(data,f);
    }
    const chegada=T.toMin(filas[0].paradas.at(-1).real);
    await assert.rejects(FILA.retornarAFila(data,filas[0].veiculoId,{nowMin:chegada+1}),/Descanso mínimo/);
    for(const f of filas){
      const fim=T.toMin(f.paradas.at(-1).real);
      await FILA.retornarAFila(data,f.veiculoId,{nowMin:fim+10});
    }
  }
  const final=await FILA.build(data,ctx.COOP.ROTA_PADRAO);
  assert.equal(final.length,28);
  for(const f of final){
    assert.equal(f.viagemNum,4);
    assert.equal(f.sentido,"volta");
    assert.equal(f.historicoViagens.map(v=>v.sentido).join(","),"ida,volta,ida");
  }
  assert.equal((await Modalidade.indicadores(data)).viagensConcluidas,84);
});

// Testa a política de telemetria aprovada no CMD001-A, lendo DIRETO do
// arquivo canônico em outputs/ (não a cópia/wrapper de browser em
// telemetria.js) — garante que o wrapper nunca pode divergir da política
// já aprovada sem que estes testes acusem a divergência.
import test from "node:test";
import assert from "node:assert/strict";
import { classificarLocalizacao, autorizarColeta, intervaloEnvioMs } from "../../outputs/telemetria-cmd001-a.mjs";

test("classificarLocalizacao: amostra simulada é sempre 'simulacao', mesmo com tempos válidos", () => {
  const r = classificarLocalizacao({
    amostra: { origem: "simulacao", capturadaEm: 1000, recebidaEm: 1000 },
    agora: 1000, conectado: true, falhaGps: false, limiteAtualMs: 5000, limiteSinalMs: 20000,
  });
  assert.equal(r, "simulacao");
});

test("classificarLocalizacao: sem amostra nenhuma -> sem-sinal", () => {
  assert.equal(classificarLocalizacao({ amostra: null, agora: 1000, conectado: true, falhaGps: false, limiteAtualMs: 5000, limiteSinalMs: 20000 }), "sem-sinal");
});

test("classificarLocalizacao: tempos não finitos -> sem-sinal", () => {
  const r = classificarLocalizacao({
    amostra: { capturadaEm: NaN, recebidaEm: 1000 }, agora: 1000,
    conectado: true, falhaGps: false, limiteAtualMs: 5000, limiteSinalMs: 20000,
  });
  assert.equal(r, "sem-sinal");
});

test("classificarLocalizacao: capturadaEm no futuro em relação a recebidaEm -> sem-sinal (ordem inválida)", () => {
  const r = classificarLocalizacao({
    amostra: { capturadaEm: 2000, recebidaEm: 1000 }, agora: 3000,
    conectado: true, falhaGps: false, limiteAtualMs: 5000, limiteSinalMs: 20000,
  });
  assert.equal(r, "sem-sinal");
});

test("classificarLocalizacao: recebidaEm no futuro em relação a agora -> sem-sinal (ordem inválida)", () => {
  const r = classificarLocalizacao({
    amostra: { capturadaEm: 1000, recebidaEm: 5000 }, agora: 3000,
    conectado: true, falhaGps: false, limiteAtualMs: 5000, limiteSinalMs: 20000,
  });
  assert.equal(r, "sem-sinal");
});

test("classificarLocalizacao: falhaGps=true -> sem-sinal mesmo com amostra fresca", () => {
  const r = classificarLocalizacao({
    amostra: { capturadaEm: 1000, recebidaEm: 1000 }, agora: 1000,
    conectado: true, falhaGps: true, limiteAtualMs: 5000, limiteSinalMs: 20000,
  });
  assert.equal(r, "sem-sinal");
});

test("classificarLocalizacao: idade >= limiteSinalMs -> sem-sinal (sinal expirado)", () => {
  const r = classificarLocalizacao({
    amostra: { capturadaEm: 0, recebidaEm: 0 }, agora: 20000,
    conectado: true, falhaGps: false, limiteAtualMs: 5000, limiteSinalMs: 20000,
  });
  assert.equal(r, "sem-sinal");
});

test("classificarLocalizacao: desconectado e idade >= limiteAtualMs -> ultima-conhecida", () => {
  const r = classificarLocalizacao({
    amostra: { capturadaEm: 0, recebidaEm: 0 }, agora: 6000,
    conectado: false, falhaGps: false, limiteAtualMs: 5000, limiteSinalMs: 20000,
  });
  assert.equal(r, "ultima-conhecida");
});

test("classificarLocalizacao: conectado mas idade >= limiteAtualMs -> ultima-conhecida", () => {
  const r = classificarLocalizacao({
    amostra: { capturadaEm: 0, recebidaEm: 0 }, agora: 6000,
    conectado: true, falhaGps: false, limiteAtualMs: 5000, limiteSinalMs: 20000,
  });
  assert.equal(r, "ultima-conhecida");
});

test("classificarLocalizacao: conectado e amostra fresca -> atualizada", () => {
  const r = classificarLocalizacao({
    amostra: { capturadaEm: 0, recebidaEm: 0 }, agora: 1000,
    conectado: true, falhaGps: false, limiteAtualMs: 5000, limiteSinalMs: 20000,
  });
  assert.equal(r, "atualizada");
});

test("autorizarColeta: true só quando perfil motorista + viagem ativa + mesma cooperativa + mesmo motorista + dentro da janela", () => {
  const sessao = { perfil: "motorista", cooperativaId: "coopA", motoristaId: "m1" };
  const viagem = { ativa: true, cooperativaId: "coopA", motoristaId: "m1", inicioAutorizado: 1000, fimAutorizado: 2000 };
  assert.equal(autorizarColeta({ sessao, viagem, agora: 1500 }), true);
});

test("autorizarColeta: false se perfil não é motorista", () => {
  const sessao = { perfil: "fiscal", cooperativaId: "coopA", motoristaId: "m1" };
  const viagem = { ativa: true, cooperativaId: "coopA", motoristaId: "m1", inicioAutorizado: 1000, fimAutorizado: 2000 };
  assert.equal(autorizarColeta({ sessao, viagem, agora: 1500 }), false);
});

test("autorizarColeta: false se viagem não está ativa", () => {
  const sessao = { perfil: "motorista", cooperativaId: "coopA", motoristaId: "m1" };
  const viagem = { ativa: false, cooperativaId: "coopA", motoristaId: "m1", inicioAutorizado: 1000, fimAutorizado: 2000 };
  assert.equal(autorizarColeta({ sessao, viagem, agora: 1500 }), false);
});

test("autorizarColeta: false se cooperativaId da sessão diverge da viagem (isolamento entre cooperativas)", () => {
  const sessao = { perfil: "motorista", cooperativaId: "coopA", motoristaId: "m1" };
  const viagem = { ativa: true, cooperativaId: "coopB", motoristaId: "m1", inicioAutorizado: 1000, fimAutorizado: 2000 };
  assert.equal(autorizarColeta({ sessao, viagem, agora: 1500 }), false);
});

test("autorizarColeta: false se motoristaId da sessão diverge da viagem (um motorista não autoriza o outro)", () => {
  const sessao = { perfil: "motorista", cooperativaId: "coopA", motoristaId: "m1" };
  const viagem = { ativa: true, cooperativaId: "coopA", motoristaId: "m2", inicioAutorizado: 1000, fimAutorizado: 2000 };
  assert.equal(autorizarColeta({ sessao, viagem, agora: 1500 }), false);
});

test("autorizarColeta: false antes do início autorizado", () => {
  const sessao = { perfil: "motorista", cooperativaId: "coopA", motoristaId: "m1" };
  const viagem = { ativa: true, cooperativaId: "coopA", motoristaId: "m1", inicioAutorizado: 1000, fimAutorizado: 2000 };
  assert.equal(autorizarColeta({ sessao, viagem, agora: 999 }), false);
});

test("autorizarColeta: false no instante exato do fim autorizado (limite é exclusivo)", () => {
  const sessao = { perfil: "motorista", cooperativaId: "coopA", motoristaId: "m1" };
  const viagem = { ativa: true, cooperativaId: "coopA", motoristaId: "m1", inicioAutorizado: 1000, fimAutorizado: 2000 };
  assert.equal(autorizarColeta({ sessao, viagem, agora: 2000 }), false);
});

test("autorizarColeta: false se cooperativaId da sessão está vazio/ausente", () => {
  const sessao = { perfil: "motorista", cooperativaId: "", motoristaId: "m1" };
  const viagem = { ativa: true, cooperativaId: "", motoristaId: "m1", inicioAutorizado: 1000, fimAutorizado: 2000 };
  assert.equal(autorizarColeta({ sessao, viagem, agora: 1500 }), false);
});

test("intervaloEnvioMs: perto de ponto -> 5s, independente de estar em movimento", () => {
  assert.equal(intervaloEnvioMs({ pertoDePonto: true, emMovimento: true }), 5000);
  assert.equal(intervaloEnvioMs({ pertoDePonto: true, emMovimento: false }), 5000);
});

test("intervaloEnvioMs: longe de ponto e em movimento -> 15s", () => {
  assert.equal(intervaloEnvioMs({ pertoDePonto: false, emMovimento: true }), 15000);
});

test("intervaloEnvioMs: longe de ponto e parado -> 45s", () => {
  assert.equal(intervaloEnvioMs({ pertoDePonto: false, emMovimento: false }), 45000);
});

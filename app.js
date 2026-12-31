// Minhas Metas: app pessoal, com banco próprio no Supabase.
// Os minutos de cardio vêm do app Vitá, que lê o relógio e guarda os treinos no banco dele.
import { ANIMO, CALMA } from "./frases.js";
import { ANO, completo, diasDoAno, diasDoMes, isoLocal, minutosPorDia, resumo, situacao } from "./logica.js";

const DEMO = location.hostname === "localhost" && new URLSearchParams(location.search).has("demo");
// Chaves publicáveis: quem protege os dados são as regras do banco (cada um só lê o que é seu).
const BANCO = ["https://rihxhozesoisxxcdnkih.supabase.co", "sb_publishable_KcmExeOHU6cezdkIuF5-cg_yZRhcmOQ"];
const banco = BANCO && supabase.createClient(...BANCO);
const vita = supabase.createClient("https://giqgadqepzhtlgnojauf.supabase.co", "sb_publishable_hiEfA2wsQKJ_m7GCvM-rOw_M6rmGKa1", { auth: { storageKey: "metas-vita" } });

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const AREAS = [["saude", "Saúde"], ["pessoal", "Pessoal"], ["profissional", "Profissional"]];
const PRIMEIRO = `${ANO}-01-01`, ULTIMO = `${ANO}-12-31`;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hojeISO = () => (DEMO && new URLSearchParams(location.search).get("hoje")) || isoLocal(new Date());
const br = (iso) => iso.split("-").reverse().slice(0, 2).join("/");
const plural = (n) => `${n} ${n === 1 ? "dia" : "dias"}`;

let eu = null, metas = [], marcas = {}, minutos = null, erroVita = "", aba = "hoje", mes = null;
const marcados = (id) => (marcas[id] ||= new Set());

const saude = () => metas.filter((m) => m.area === "saude" && ["fazer", "cardio"].includes(m.tipo));
const saudeFeita = (dia) => completo(saude(), dia, hojeISO(), marcas, minutos);

// Uma frase por dia, sem repetir até a lista acabar. A mesma aparece na janela e fica na tela Hoje.
const frase = (lista, dia) => { const [t, autor] = lista[Math.max(0, diasDoAno().indexOf(dia)) % lista.length]; return `<blockquote>${esc(t)}<cite>${esc(autor)}</cite></blockquote>`; };
function mostrarFrase(titulo, lista, dia) {
  $("#frase").innerHTML = `<h2>${titulo}</h2>${frase(lista, dia)}<button class="acao" data-fechar>Fechar</button>`;
  if (!$("#frase").open) $("#frase").showModal();
}
function festejar(dia) {
  if (dia === hojeISO()) localStorage.setItem("metas-festejado", dia);
  mostrarFrase("Saúde do dia completa", ANIMO, dia);
}

let relogioAviso;
function avisar(t) { const a = $("#aviso"); a.textContent = t; a.classList.add("ver"); clearTimeout(relogioAviso); relogioAviso = setTimeout(() => a.classList.remove("ver"), 3500); }

// Lê tudo, de 1000 em 1000 (o banco corta aí, e um corte calado viraria "não fiz").
async function lerTudo(consulta) {
  const linhas = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await consulta().range(i, i + 999);
    if (error) throw error;
    linhas.push(...data);
    if (data.length < 1000) return linhas;
  }
}

async function carregarMetas() {
  if (DEMO) { ({ metas, marcas } = (await import("./demo.js")).dados(hojeISO())); eu = { email: "demo" }; return; }
  const { data: { session } } = await banco.auth.getSession();
  eu = session?.user || null;
  if (!eu) return;
  const [m, k] = await Promise.all([
    lerTudo(() => banco.from("metas").select("id, area, nome, tipo, alvo, detalhe").order("ordem").order("id")),
    lerTudo(() => banco.from("metas_marcas").select("meta_id, dia").order("dia").order("meta_id")),
  ]);
  metas = m; marcas = {};
  for (const { meta_id, dia } of k) marcados(meta_id).add(dia);
}

async function carregarVita() {
  if (DEMO) { minutos = (await import("./demo.js")).minutos(hojeISO()); return; }
  const { data: { session } } = await vita.auth.getSession();
  if (!session) { minutos = null; return; }
  try {
    // Só a ficha de quem entrou: uma conta da equipe da clínica enxergaria todos os pacientes.
    const { data: ficha, error } = await vita.from("pacientes").select("id").eq("perfil_id", session.user.id).limit(1).maybeSingle();
    if (error) throw error;
    if (!ficha) { minutos = null; erroVita = "Esta conta do Vitá não tem ficha de paciente. Entre com a conta que você usa no celular."; await vita.auth.signOut({ scope: "local" }); return; }
    const treinos = await lerTudo(() => vita.from("saude_dados").select("inicio, fim, valor, extra").eq("paciente_id", ficha.id).eq("tipo", "treino")
      .gte("inicio", new Date(ANO, 0, 1).toISOString()).lt("inicio", new Date(ANO + 1, 0, 1).toISOString()).order("inicio"));
    minutos = minutosPorDia(treinos); erroVita = "";
  } catch { erroVita = "Não consegui ler o relógio agora. Os minutos podem estar desatualizados."; }
}

async function marcar(meta, dia, por) {
  const s = marcados(meta.id), antes = new Set(s), jaFeita = saudeFeita(dia);
  if (meta.tipo === "unica") s.clear();
  if (por) s.add(dia); else s.delete(dia);
  desenhar();
  const { error } = DEMO ? {} : por
    ? await banco.from("metas_marcas").upsert({ meta_id: meta.id, dia }, { onConflict: "user_id,meta_id,dia", ignoreDuplicates: true })
    : await banco.from("metas_marcas").delete().eq("meta_id", meta.id).eq("dia", dia);
  if (error) { marcas[meta.id] = antes; desenhar(); avisar("Não consegui salvar. Confira a internet e tente de novo."); return; }
  if (por && meta.tipo === "evitar") mostrarFrase("Respire fundo", CALMA, dia);
  else if (por && !jaFeita && saudeFeita(dia)) festejar(dia);
}

// ---------- Telas ----------
const entrar = (id, titulo, texto, botao, erro = "") => `<form class="carta" id="${id}"><h3>${titulo}</h3><p>${texto}</p>
  <label>E-mail<input name="email" type="email" autocomplete="username" required></label>
  <label>Senha<input name="senha" type="password" autocomplete="current-password" required></label>
  <p class="erro" role="alert">${esc(erro)}</p><button class="acao">${botao}</button></form>`;

function cartaoHoje(m, hoje, dentro) {
  const s = marcados(m.id), sit = situacao(m, hoje, hoje, s, minutos), trava = dentro ? "" : "disabled";
  let selo = "", corpo = "", botao = "";
  if (m.tipo === "aguardando") selo = `<span class="selo">Aguardando</span>`;
  else if (m.tipo === "unica") {
    const dia = [...s][0];
    selo = dia ? `<span class="selo ok">Feito em ${br(dia)}</span>` : `<span class="selo aberto">Ainda não</span>`;
    botao = `<button class="acao ${dia ? "desfaz" : ""}" data-meta="${esc(m.id)}" data-dia="${dia || hoje}" data-por="${dia ? "" : 1}" ${dia ? "" : trava}>${dia ? "Desfazer" : "Já fiz"}</button>`;
  } else if (!dentro) selo = "";
  else if (m.tipo === "evitar") {
    const errou = sit === "nao";
    selo = `<span class="selo ${errou ? "nao" : "ok"}">${errou ? "Perdi a calma" : "Calmo até agora"}</span>`;
    botao = `<button class="acao ${errou ? "desfaz" : "nao"}" data-meta="${esc(m.id)}" data-dia="${hoje}" data-por="${errou ? "" : 1}">${errou ? "Desfazer" : "Hoje eu perdi a calma"}</button>`;
    if (errou) corpo = frase(CALMA, hoje);
  } else if (m.tipo === "fazer") {
    const fez = sit === "ok";
    selo = `<span class="selo ${fez ? "ok" : "aberto"}">${fez ? "Feito" : "Falta fazer"}</span>`;
    botao = `<button class="acao ${fez ? "desfaz" : ""}" data-meta="${esc(m.id)}" data-dia="${hoje}" data-por="${fez ? "" : 1}">${fez ? "Desfazer" : "Fiz hoje"}</button>`;
  } else {
    const n = minutos?.[hoje] || 0, relogio = n >= m.alvo, mao = s.has(hoje);
    selo = `<span class="selo ${sit === "ok" ? "ok" : "aberto"}">${mao && !relogio ? "Feito sem relógio" : minutos ? `${n} de ${m.alvo} min` : "Falta fazer"}</span>`;
    if (minutos) corpo = `<div class="barra"><i style="width:${Math.min(100, (n / m.alvo) * 100)}%"></i></div><p>Vem do relógio. Para atualizar, abra o app Vitá no celular.</p>`;
    if (!relogio) botao = `<button class="acao ${mao ? "desfaz" : ""}" data-meta="${esc(m.id)}" data-dia="${hoje}" data-por="${mao ? "" : 1}">${mao ? "Desfazer" : "Fiz sem o relógio"}</button>`;
  }
  if (m.tipo === "cardio" && erroVita && minutos) corpo += `<p class="erro">${esc(erroVita)}</p>`;
  const cartao = `<section class="carta"><div class="linha"><h3>${esc(m.nome)}</h3>${selo}</div>${m.detalhe ? `<p>${esc(m.detalhe)}</p>` : ""}${corpo}${botao}</section>`;
  return m.tipo === "cardio" && !minutos
    ? cartao + entrar("ligar-vita", "Ligar o relógio", "Entre uma vez com a conta que você usa no app Vitá. O app lê só os minutos dos treinos.", "Ligar", erroVita) : cartao;
}

function telaHoje() {
  const hoje = hojeISO(), dentro = hoje >= PRIMEIRO && hoje <= ULTIMO;
  const nota = hoje < PRIMEIRO ? `<div class="nota">A contagem começa em 1º de janeiro de ${ANO}. Os botões dos dias abrem nessa data.</div>`
    : hoje > ULTIMO ? `<div class="nota">O ano de ${ANO} terminou. Veja o resultado em Evolução.</div>` : "";
  return nota + AREAS.map(([id, nome]) => {
    const l = metas.filter((m) => m.area === id);
    const extra = id !== "saude" || !dentro ? "" : saudeFeita(hoje) ? `<section class="carta feita"><h3>Saúde do dia completa</h3>${frase(ANIMO, hoje)}</section>`
      : `<p class="dica">Marque o que você fizer. O que ficar sem marcar conta como não feito.</p>`;
    return l.length ? `<h2>${nome}</h2>${extra}${l.map((m) => cartaoHoje(m, hoje, dentro)).join("")}` : "";
  }).join("");
}

function telaEvolucao() {
  const hoje = hojeISO(), dias = diasDoMes(mes), vazios = new Date(ANO, mes, 1).getDay();
  const topo = `<div class="mes"><button data-mes="-1" aria-label="Mês anterior" ${mes === 0 ? "disabled" : ""}>‹</button><b>${MESES[mes]} de ${ANO}</b><button data-mes="1" aria-label="Próximo mês" ${mes === 11 ? "disabled" : ""}>›</button></div>`;
  return topo + metas.filter((m) => ["evitar", "fazer", "cardio"].includes(m.tipo)).map((m) => {
    const s = marcados(m.id);
    const r = resumo(m, dias, hoje, s, minutos), a = resumo(m, diasDoAno(), hoje, s, minutos);
    const [bom, ruim] = m.tipo === "evitar" ? ["calmo", "nervoso"] : ["feito", "não feito"];
    const caixa = (t, x) => `<div>${t}<b>${x.pct === null ? "—" : x.pct + "%"}</b>${plural(x.ok)} ${bom}${x.ok === 1 ? "" : "s"}<br>${plural(x.nao)} ${ruim}${x.nao === 1 ? "" : "s"}</div>`;
    const cal = dias.map((d) => {
      const st = situacao(m, d, hoje, s, minutos), min = m.tipo === "cardio" && minutos && st !== "futuro" ? minutos[d] || 0 : null, relogio = min !== null && min >= m.alvo;
      const nome = { ok: bom, nao: ruim, aberto: "em aberto", futuro: "ainda não chegou", sem: "relógio não ligado" }[st] + (m.tipo === "cardio" && st === "ok" && !relogio ? " sem relógio" : "");
      return `<button class="${st} ${d === hoje ? "hoje" : ""}" aria-label="${br(d)}: ${nome}${min === null ? "" : `, ${min} minutos`}" ${relogio || st === "futuro" ? "disabled" : ""} data-meta="${esc(m.id)}" data-dia="${d}" data-por="${s.has(d) ? "" : 1}">${+d.slice(8)}${min === null ? "" : `<small>${st === "ok" && !relogio ? "✓" : min + "m"}</small>`}</button>`;
    }).join("");
    const ano = MESES.map((n, i) => { const x = resumo(m, diasDoMes(i), hoje, s, minutos).pct; return `<div title="${n}: ${x === null ? "sem dados" : x + "%"}"><div class="col"><i style="height:${x || 0}%"></i></div>${n[0]}</div>`; }).join("");
    return `<section class="carta"><h3>${esc(m.nome)}</h3><div class="numeros">${caixa("No mês", r)}${caixa("No ano", a)}</div>
      <div class="cal">${[..."DSTQQSS"].map((x) => `<span>${x}</span>`).join("")}${"<span></span>".repeat(vazios)}${cal}</div>
      <p>${m.tipo !== "cardio" ? "Toque em um dia para corrigir." : minutos ? "Fez sem o relógio? Toque no dia para marcar." : "Ligue o relógio na aba Hoje para ver os minutos. Fez sem ele? Toque no dia para marcar."}</p><div class="ano">${ano}</div></section>`;
  }).join("");
}

function desenhar() {
  const hoje = hojeISO();
  if (mes === null) mes = hoje < PRIMEIRO ? 0 : hoje > ULTIMO ? 11 : +hoje.slice(5, 7) - 1;
  $("#sub").textContent = new Date(hoje + "T12:00").toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  $("#abas").hidden = !eu || !metas.length;
  document.querySelectorAll("#abas button").forEach((b) => { const a = b.dataset.aba === aba; b.classList.toggle("ativa", a); b.setAttribute("aria-current", a ? "page" : "false"); });
  if (!eu) $("#tela").innerHTML = entrar("entrar", "Entrar", "Entre com o seu e-mail e senha.", "Entrar");
  else if (!metas.length) $("#tela").innerHTML = `<p class="vazio">Nenhuma meta cadastrada para ${esc(eu.email)}.</p>`;
  else $("#tela").innerHTML = aba === "hoje" ? telaHoje() : telaEvolucao();
}

async function carregar() {
  if (!BANCO && !DEMO) { $("#tela").innerHTML = `<p class="vazio">O app está quase pronto. Falta ligar o banco de dados.</p>`; return; }
  try { await carregarMetas(); if (eu && metas.some((m) => m.tipo === "cardio")) await carregarVita(); desenhar();
    // Completou pelo relógio, sem toque nenhum: mostra a frase uma vez no dia.
    if (eu && saudeFeita(hojeISO()) && localStorage.getItem("metas-festejado") !== hojeISO()) festejar(hojeISO()); }
  catch { if (metas.length) avisar("Sem conexão. Mostrando o que já estava aberto."); else $("#tela").innerHTML = `<div class="vazio"><p>Não consegui carregar. Confira a internet.</p><button class="acao" data-tentar>Tentar de novo</button></div>`; }
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if ("fechar" in b.dataset) $("#frase").close();
  else if (b.dataset.aba) { aba = b.dataset.aba; desenhar(); scrollTo(0, 0); }
  else if (b.dataset.mes) { mes += +b.dataset.mes; desenhar(); }
  else if ("tentar" in b.dataset) carregar();
  else if (b.dataset.meta) { const m = metas.find((x) => x.id === b.dataset.meta); if (m) marcar(m, b.dataset.dia, !!b.dataset.por); }
});

document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, bt = f.querySelector("button"), cli = f.id === "entrar" ? banco : vita;
  bt.disabled = true;
  const { error } = await cli.auth.signInWithPassword({ email: f.email.value.trim().toLowerCase(), password: f.senha.value });
  if (error) { f.querySelector(".erro").textContent = error.status === 400 ? "E-mail ou senha incorretos." : "Não consegui entrar. Confira a internet."; bt.disabled = false; return; }
  erroVita = ""; await carregar();
});

// Ao voltar para o app: atualiza (virou o dia, chegou treino novo), sem apagar um login sendo digitado.
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && !document.activeElement?.closest("form")) carregar(); });
if ("serviceWorker" in navigator && !DEMO) navigator.serviceWorker.register("sw.js").catch(() => {});
carregar();

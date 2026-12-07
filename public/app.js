const COR = { branco: 'Branco', azul: 'Azul', preto: 'Preto', vermelho: 'Vermelho', verde: 'Verde', incolor: 'Incolor' };
const ORDEM = Object.keys(COR);
const PRES = { M: 'Mint', NM: 'Near Mint', SP: 'Slightly Played', MP: 'Moderately Played', HP: 'Heavily Played', D: 'Damaged' };
const st = { cartas: [], baralhos: [], filtro: { q: '', cores: new Set(), pres: '' }, addQ: '' };

const $ = s => document.querySelector(s);
const enc = encodeURIComponent;

// Cria elementos sem innerHTML (nomes de cartas têm apóstrofos e vírgulas)
function h(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...filhos.flat().filter(x => x != null && x !== false));
  return e;
}

async function api(url, metodo = 'GET', corpo) {
  const r = await fetch('/api' + url, {
    method: metodo,
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = r.status === 204 ? null : await r.json();
  if (!r.ok) throw new Error(j?.erro || 'Erro inesperado.');
  return j;
}

function toast(msg, erro) {
  const t = h('div', { class: 'toast' + (erro ? ' erro' : '') }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 4500);
}

// Executa uma ação da API; mostra erro em toast e devolve true/false
async function acao(fn, ok) {
  try { await fn(); if (ok) toast(ok); return true; }
  catch (e) { toast(e.message, true); return false; }
}

const ordenar = cs => [...cs].sort((a, b) => ORDEM.indexOf(a) - ORDEM.indexOf(b));
const pip = c => h('span', { class: 'pip ' + c, title: COR[c] });
const pips = cs => h('span', { class: 'pips' }, ordenar(cs).map(pip));
const medidor = n => h('div', { class: 'medidor', role: 'img', 'aria-label': `${n} de 99 cartas` },
  Array.from({ length: 99 }, (_, i) => h('i', { class: i < n ? 'on' : '' })));

function dialogo(titulo, corpo, aoEnviar, rotulo = 'Salvar') {
  const erro = h('p', { class: 'erro-form' });
  const form = h('form', { method: 'dialog' },
    h('h2', {}, titulo), corpo, erro,
    h('div', { class: 'acoes' },
      h('button', { type: 'button', onclick: () => d.close() }, 'Cancelar'),
      h('button', { class: 'pri' }, rotulo)));
  const d = h('dialog', {}, form);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    erro.textContent = '';
    try { await aoEnviar(new FormData(form)); d.close(); }
    catch (x) { erro.textContent = x.message; }
  });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
}

/* ---------- Coleção ---------- */

function formCarta(c) {
  const nova = !c;
  const sel = new Set(c?.cores || []);
  const opcoes = ORDEM.map(cor => {
    const i = h('input', { type: 'checkbox', name: 'cores', value: cor, checked: sel.has(cor) });
    i.addEventListener('change', () => {
      if (!i.checked) return;
      i.closest('form').querySelectorAll('[name=cores]').forEach(o => {
        if (o !== i && (cor === 'incolor' || o.value === 'incolor')) o.checked = false;
      });
    });
    return h('label', { class: 'cor-opt' }, i, pip(cor), COR[cor]);
  });
  const corpo = h('div', { class: 'campos' },
    h('label', {}, 'Nome', h('input', { name: 'nome', value: c?.nome || '', maxlength: 50, required: true, disabled: !nova })),
    h('label', {}, 'Edição', h('input', { name: 'edicao', value: c?.edicao || 'Edição Padrão', maxlength: 50, required: true })),
    h('label', {}, 'Estado de preservação',
      h('select', { name: 'preservacao' }, Object.entries(PRES).map(([k, v]) =>
        h('option', { value: k, selected: (c?.preservacao || 'NM') === k }, `${k} - ${v}`)))),
    h('label', {}, nova ? 'Quantidade (se a carta já existe, soma às cópias atuais)' : `Quantidade (mínimo ${Math.max(1, c.em_uso)}, pois ${c.em_uso} estão em baralhos)`,
      h('input', { name: 'quantidade', type: 'number', min: nova ? 1 : Math.max(1, c.em_uso), value: c?.quantidade || 1, required: true })),
    h('fieldset', { class: 'cores-campo' }, h('legend', {}, 'Cores (até 5; incolor não combina com as demais)'), opcoes));

  dialogo(nova ? 'Nova carta' : 'Editar carta', corpo, async fd => {
    const req = {
      nome: nova ? fd.get('nome') : c.nome, edicao: fd.get('edicao'), preservacao: fd.get('preservacao'),
      quantidade: Number(fd.get('quantidade')), cores: fd.getAll('cores'),
    };
    if (nova) {
      const r = await api('/cartas', 'POST', req);
      toast(r.nova ? 'Carta adicionada.' : 'A carta já existia: as cópias foram somadas.');
    } else {
      await api('/cartas/' + enc(c.nome), 'PUT', req);
      toast('Carta atualizada.');
    }
    render();
  }, nova ? 'Adicionar carta' : 'Salvar alterações');
}

async function excluirCarta(c) {
  if (!confirm(`Excluir "${c.nome}" da coleção?`)) return;
  if (await acao(() => api('/cartas/' + enc(c.nome), 'DELETE'), 'Carta excluída.')) render();
}

async function telaCartas() {
  st.cartas = await api('/cartas');
  const f = st.filtro;
  const corpo = h('tbody');
  const resumo = h('span', { class: 'resumo' });

  const linha = c => h('tr', {},
    h('td', { class: 'nome' }, c.nome),
    h('td', {}, pips(c.cores)),
    h('td', {}, c.edicao),
    h('td', { title: PRES[c.preservacao] }, c.preservacao),
    h('td', { class: 'num', title: c.baralhos.length ? 'Em: ' + c.baralhos.join(', ') : 'Fora de baralhos' }, `${c.em_uso}/${c.quantidade}`),
    h('td', { class: 'acoes-linha' },
      h('button', { class: 'peq', onclick: () => formCarta(c) }, 'Editar'), ' ',
      h('button', { class: 'peq perigo', onclick: () => excluirCarta(c) }, 'Excluir')));

  const pintar = () => {
    const q = f.q.toLowerCase();
    const r = st.cartas.filter(c => c.nome.toLowerCase().includes(q) && (!f.pres || c.preservacao === f.pres)
      && [...f.cores].every(x => c.cores.includes(x)));
    resumo.textContent = `${r.length} cartas, ${r.reduce((s, c) => s + c.quantidade, 0)} cópias`;
    corpo.replaceChildren(...(r.length ? r.map(linha)
      : [h('tr', {}, h('td', { colspan: 6, class: 'vazio' }, 'Nenhuma carta encontrada. Ajuste os filtros ou adicione uma carta.'))]));
  };

  const filtros = ORDEM.map(cor => {
    const b = h('button', {
      type: 'button', class: 'filtro-cor', title: 'Filtrar: ' + COR[cor], 'aria-pressed': String(f.cores.has(cor)),
      onclick: () => {
        f.cores.has(cor) ? f.cores.delete(cor) : f.cores.add(cor);
        b.setAttribute('aria-pressed', String(f.cores.has(cor)));
        pintar();
      },
    }, pip(cor));
    return b;
  });

  $('#app').replaceChildren(
    h('div', { class: 'topo' }, h('h1', {}, 'Coleção'), h('button', { class: 'pri', onclick: () => formCarta() }, 'Nova carta')),
    h('div', { class: 'ferramentas' },
      h('input', { type: 'search', placeholder: 'Buscar por nome', 'aria-label': 'Buscar por nome', value: f.q, oninput: e => { f.q = e.target.value; pintar(); } }),
      filtros,
      h('select', { 'aria-label': 'Filtrar por preservação', onchange: e => { f.pres = e.target.value; pintar(); } },
        h('option', { value: '' }, 'Qualquer estado'),
        Object.entries(PRES).map(([k, v]) => h('option', { value: k, selected: f.pres === k }, `${k} - ${v}`))),
      resumo),
    h('div', { class: 'tabela-rolagem' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Carta'), h('th', {}, 'Cores'), h('th', {}, 'Edição'), h('th', {}, 'Estado'),
        h('th', { class: 'num', title: 'Cópias em baralhos / cópias que você tem' }, 'Em uso'), h('th', {}))),
      corpo)));
  pintar();
}

/* ---------- Baralhos ---------- */

async function formBaralho() {
  st.cartas = await api('/cartas');
  dialogo('Novo baralho', h('div', { class: 'campos' },
    h('label', {}, 'Nome do baralho', h('input', { name: 'nome', maxlength: 50, required: true })),
    h('label', {}, 'Comandante (uma carta da coleção)',
      h('input', { name: 'comandante', list: 'lista-cartas', required: true, autocomplete: 'off' }),
      h('datalist', { id: 'lista-cartas' }, st.cartas.map(c => h('option', { value: c.nome }))))),
  async fd => {
    const nome = fd.get('nome').trim();
    await api('/baralhos', 'POST', { nome, comandante: fd.get('comandante').trim() });
    toast('Baralho criado.');
    location.hash = '#/baralho/' + enc(nome);
  }, 'Criar baralho');
}

async function telaBaralhos() {
  st.baralhos = await api('/baralhos');
  $('#app').replaceChildren(
    h('div', { class: 'topo' }, h('h1', {}, 'Baralhos'), h('button', { class: 'pri', onclick: formBaralho }, 'Novo baralho')),
    st.baralhos.length
      ? h('div', { class: 'grade' }, st.baralhos.map(b =>
        h('a', { class: 'baralho', href: '#/baralho/' + enc(b.nome) },
          h('strong', {}, b.nome),
          h('span', { class: 'cmd' }, 'Comandante: ' + b.comandante),
          pips(b.cores),
          medidor(b.total_de_cartas),
          h('span', {}, `${b.total_de_cartas} de 99 cartas`,
            h('span', { class: 'selo ' + (b.incompleto ? 'inc' : 'ok') }, b.incompleto ? 'Incompleto' : 'Completo')))))
      : h('p', { class: 'vazio' }, 'Nenhum baralho ainda. Crie um escolhendo o comandante entre as suas cartas.'));
}

async function telaBaralho(nome) {
  const [{ baralho: b, comandante: cmd, cartas }, todas] = await Promise.all([api('/baralhos/' + enc(nome)), api('/cartas')]);
  st.cartas = todas;
  const base = `/baralhos/${enc(nome)}/cartas`;
  const depois = ok => ok && render();

  const mudar = (c, q) => acao(() => api(`${base}/${enc(c.nome)}`, 'PUT', { quantidade: q })).then(depois);
  const remover = c => acao(() => api(`${base}/${enc(c.nome)}`, 'DELETE'), `"${c.nome}" removida do baralho.`).then(depois);
  const adicionar = (c, q) => acao(() => api(base, 'POST', { nome_carta: c.nome, quantidade: q })).then(depois);
  const excluir = async () => {
    if (!confirm(`Excluir o baralho "${b.nome}"? As cartas voltam a ficar livres na coleção.`)) return;
    if (await acao(() => api('/baralhos/' + enc(nome), 'DELETE'), 'Baralho excluído.')) location.hash = '#/baralhos';
  };

  const linha = c => h('tr', {},
    h('td', { class: 'nome' }, c.nome),
    h('td', {}, pips(c.cores)),
    h('td', { class: 'num' }, h('span', { class: 'qtd' },
      h('button', { class: 'peq', 'aria-label': 'Diminuir', disabled: c.quantidade <= 1, onclick: () => mudar(c, c.quantidade - 1) }, '−'),
      h('output', {}, c.quantidade),
      h('button', { class: 'peq', 'aria-label': 'Aumentar', onclick: () => mudar(c, c.quantidade + 1) }, '+'))),
    h('td', { class: 'acoes-linha' }, h('button', { class: 'peq perigo', onclick: () => remover(c) }, 'Remover')));

  const livres = st.cartas.filter(c => c.nome !== b.comandante && c.quantidade - c.em_uso > 0);
  const lista = h('div', { class: 'livres' });
  const pintar = () => {
    const q = st.addQ.toLowerCase();
    const r = livres.filter(c => c.nome.toLowerCase().includes(q));
    lista.replaceChildren(...(r.length ? r.map(c => {
      const disp = c.quantidade - c.em_uso;
      const n = h('input', { type: 'number', min: 1, max: disp, value: 1, 'aria-label': 'Quantidade a adicionar' });
      return h('div', { class: 'livre' },
        h('span', { class: 'nome' }, c.nome), pips(c.cores),
        disp > 1 ? n : null,
        h('span', { class: 'disp', title: 'Cópias livres na coleção' }, `${disp} livre${disp > 1 ? 's' : ''}`),
        h('button', { class: 'pri peq', onclick: () => adicionar(c, disp > 1 ? Number(n.value) : 1) }, 'Adicionar'));
    }) : [h('p', { class: 'vazio' }, 'Nenhuma carta livre com esse nome.')]));
  };

  $('#app').replaceChildren(
    h('a', { class: 'voltar', href: '#/baralhos' }, '‹ Baralhos'),
    h('div', { class: 'topo' },
      h('div', {}, h('h1', {}, b.nome), h('p', { class: 'cmd' }, 'Comandante: ', cmd.nome, ' ', pips(cmd.cores))),
      h('button', { class: 'perigo', onclick: excluir }, 'Excluir baralho')),
    h('div', { class: 'resumo-baralho' },
      medidor(b.total_de_cartas),
      h('p', {}, `${b.total_de_cartas} de 99 cartas`,
        h('span', { class: 'selo ' + (b.incompleto ? 'inc' : 'ok') }, b.incompleto ? `Faltam ${99 - b.total_de_cartas}` : 'Completo'))),
    h('div', { class: 'duas' },
      h('div', { class: 'tabela-rolagem' }, cartas.length
        ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Carta'), h('th', {}, 'Cores'), h('th', { class: 'num' }, 'Qtd'), h('th', {}))),
          h('tbody', {}, cartas.map(linha)))
        : h('p', { class: 'vazio' }, 'O baralho está vazio. Adicione cartas da sua coleção ao lado.')),
      h('aside', {}, h('h2', {}, 'Adicionar da coleção'),
        h('input', { type: 'search', placeholder: 'Buscar carta livre', 'aria-label': 'Buscar carta livre', value: st.addQ, oninput: e => { st.addQ = e.target.value; pintar(); } }),
        lista)));
  pintar();
}

/* ---------- Rotas ---------- */

async function render() {
  const [rota, arg] = location.hash.replace(/^#\//, '').split('/');
  const ativa = rota === 'baralho' ? 'baralhos' : (rota || 'cartas');
  document.querySelectorAll('nav a').forEach(a => a.toggleAttribute('aria-current', a.dataset.r === ativa));
  try {
    if (rota === 'baralhos') await telaBaralhos();
    else if (rota === 'baralho') await telaBaralho(decodeURIComponent(arg));
    else await telaCartas();
  } catch (e) {
    $('#app').replaceChildren(h('p', { class: 'vazio' }, 'Não foi possível carregar: ' + e.message));
  }
}
addEventListener('hashchange', () => { st.addQ = ''; render(); });
render();

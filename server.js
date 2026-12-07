require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/magicollection',
});
const app = express();
app.use(express.json());
app.use(express.static('public'));

const CORES = ['branco', 'azul', 'preto', 'vermelho', 'verde', 'incolor'];
const PRES = ['M', 'NM', 'SP', 'MP', 'HP', 'D'];
const CORES_SQL = 'ARRAY(SELECT cor FROM cor WHERE nome_carta = c.nome)';

/* Desfaz texto UTF-8 que foi gravado como Windows-1252 (ex.: "EdiÃ§Ã£o" -> "Edição"). */
const CP1252 = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
  0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A,
  0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
function corrigirTexto(s) {
  if (typeof s !== 'string' || !/[\u00C3\u00C2]/.test(s)) return s;
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    const b = CP1252[cp] ?? cp;
    if (b > 0xFF) return s;
    bytes.push(b);
  }
  const t = Buffer.from(bytes).toString('utf8');
  return t.includes('\uFFFD') ? s : t;
}

class HttpError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}
const rota = fn => (req, res, next) => fn(req, res).catch(next);

async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

function validarCarta(b, criando) {
  const nome = String(b.nome ?? '').trim();
  const edicao = String(b.edicao ?? '').trim();
  const quantidade = Number(b.quantidade);
  const cores = [...new Set(b.cores || [])];
  if (criando && (!nome || nome.length > 50)) throw new HttpError(400, 'Informe o nome da carta (até 50 caracteres).');
  if (!edicao || edicao.length > 50) throw new HttpError(400, 'Informe a edição (até 50 caracteres).');
  if (!PRES.includes(b.preservacao)) throw new HttpError(400, 'Estado de preservação inválido.');
  if (!Number.isInteger(quantidade) || quantidade < 1) throw new HttpError(400, 'A quantidade deve ser um inteiro a partir de 1.');
  if (!cores.length || cores.some(c => !CORES.includes(c))) throw new HttpError(400, 'Escolha ao menos uma cor.');
  if (cores.includes('incolor') && cores.length > 1) throw new HttpError(400, 'Incolor não combina com outras cores.');
  return { nome, edicao, preservacao: b.preservacao, quantidade, cores };
}

/* ---------- Cartas ---------- */

app.get('/api/cartas', rota(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT c.nome, c.edicao, c.preservacao, c.quantidade,
           COALESCE((SELECT SUM(i.quantidade) FROM inclui i WHERE i.nome_carta = c.nome), 0)::int AS em_uso,
           ARRAY(SELECT i.nome_baralho FROM inclui i WHERE i.nome_carta = c.nome ORDER BY 1) AS baralhos,
           ${CORES_SQL} AS cores
    FROM carta c ORDER BY c.nome`);
  res.json(rows.map(r => ({ ...r, edicao: corrigirTexto(r.edicao) })));
}));

app.post('/api/cartas', rota(async (req, res) => {
  const d = validarCarta(req.body, true);
  const nova = await tx(async c => {
    const r = await c.query(
      `INSERT INTO carta (nome, edicao, preservacao, quantidade) VALUES ($1,$2,$3,$4)
       ON CONFLICT (nome) DO UPDATE SET quantidade = carta.quantidade + EXCLUDED.quantidade
       RETURNING (xmax = 0) AS nova`,
      [d.nome, d.edicao, d.preservacao, d.quantidade]);
    const ehNova = r.rows[0].nova;
    if (ehNova) for (const cor of d.cores) await c.query('INSERT INTO cor (nome_carta, cor) VALUES ($1,$2)', [d.nome, cor]);
    return ehNova;
  });
  res.status(201).json({ nova });
}));

app.put('/api/cartas/:nome', rota(async (req, res) => {
  const d = validarCarta(req.body, false);
  const nome = req.params.nome;
  await tx(async c => {
    const atual = (await c.query('SELECT 1 FROM carta WHERE nome=$1 FOR UPDATE', [nome])).rowCount;
    if (!atual) throw new HttpError(404, 'Carta não encontrada.');
    const { em_uso } = (await c.query('SELECT COALESCE(SUM(quantidade),0)::int AS em_uso FROM inclui WHERE nome_carta=$1', [nome])).rows[0];
    if (d.quantidade < em_uso) throw new HttpError(409, `${em_uso} cópia(s) estão em baralhos. A quantidade não pode ser menor que isso.`);
    await c.query('UPDATE carta SET edicao=$2, preservacao=$3, quantidade=$4 WHERE nome=$1', [nome, d.edicao, d.preservacao, d.quantidade]);
    await c.query('DELETE FROM cor WHERE nome_carta=$1', [nome]);
    for (const cor of d.cores) await c.query('INSERT INTO cor (nome_carta, cor) VALUES ($1,$2)', [nome, cor]);
  });
  res.json({ ok: true });
}));

app.delete('/api/cartas/:nome', rota(async (req, res) => {
  const nome = req.params.nome;
  const { rows } = await pool.query(
    `SELECT nome_baralho AS b FROM inclui WHERE nome_carta=$1
     UNION SELECT nome FROM baralho WHERE comandante=$1`, [nome]);
  if (rows.length) throw new HttpError(409, `Não dá para excluir: a carta é usada em ${rows.map(r => r.b).join(', ')}. Remova-a do baralho antes.`);
  const r = await pool.query('DELETE FROM carta WHERE nome=$1', [nome]);
  if (!r.rowCount) throw new HttpError(404, 'Carta não encontrada.');
  res.status(204).end();
}));

/* ---------- Baralhos ---------- */

app.get('/api/baralhos', rota(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT b.*, ARRAY(SELECT cor FROM cor WHERE nome_carta = b.comandante) AS cores
     FROM baralho b ORDER BY b.nome`);
  res.json(rows);
}));

app.get('/api/baralhos/:nome', rota(async (req, res) => {
  const n = req.params.nome;
  const baralho = (await pool.query('SELECT * FROM baralho WHERE nome=$1', [n])).rows[0];
  if (!baralho) throw new HttpError(404, 'Baralho não encontrado.');
  const comandante = (await pool.query(`SELECT c.nome, c.edicao, c.preservacao, ${CORES_SQL} AS cores FROM carta c WHERE c.nome=$1`, [baralho.comandante])).rows[0];
  const cartas = (await pool.query(
    `SELECT c.nome, c.edicao, c.preservacao, i.quantidade, ${CORES_SQL} AS cores
     FROM inclui i JOIN carta c ON c.nome = i.nome_carta WHERE i.nome_baralho=$1 ORDER BY c.nome`, [n])).rows;
  const limpa = c => ({ ...c, edicao: corrigirTexto(c.edicao) });
  res.json({ baralho, comandante: limpa(comandante), cartas: cartas.map(limpa) });
}));

app.post('/api/baralhos', rota(async (req, res) => {
  const nome = String(req.body.nome ?? '').trim();
  const comandante = String(req.body.comandante ?? '').trim();
  if (!nome || nome.length > 50) throw new HttpError(400, 'Informe o nome do baralho (até 50 caracteres).');
  if (!(await pool.query('SELECT 1 FROM carta WHERE nome=$1', [comandante])).rowCount)
    throw new HttpError(400, 'O comandante precisa ser uma carta da sua coleção.');
  if ((await pool.query('SELECT 1 FROM baralho WHERE nome=$1', [nome])).rowCount)
    throw new HttpError(409, 'Já existe um baralho com esse nome.');
  await pool.query('INSERT INTO baralho (nome, comandante) VALUES ($1,$2)', [nome, comandante]);
  res.status(201).json({ nome });
}));

app.delete('/api/baralhos/:nome', rota(async (req, res) => {
  const r = await pool.query('DELETE FROM baralho WHERE nome=$1', [req.params.nome]); // inclui cai em cascata
  if (!r.rowCount) throw new HttpError(404, 'Baralho não encontrado.');
  res.status(204).end();
}));

/* Define a quantidade de uma carta no baralho (somar=true acrescenta à quantidade atual).
   Os triggers só tratam INSERT/DELETE em "inclui", então atualizar = remover + inserir. */
async function definirQuantidade(c, baralho, carta, valor, somar) {
  const b = (await c.query('SELECT comandante FROM baralho WHERE nome=$1 FOR UPDATE', [baralho])).rows[0];
  if (!b) throw new HttpError(404, 'Baralho não encontrado.');
  if (b.comandante === carta) throw new HttpError(400, 'O comandante já faz parte do baralho.');
  const k = (await c.query('SELECT quantidade FROM carta WHERE nome=$1 FOR UPDATE', [carta])).rows[0];
  if (!k) throw new HttpError(404, 'Carta não encontrada.');

  const soma = async (sql, p) => (await c.query(sql, p)).rows[0].s;
  const atual = await soma('SELECT COALESCE(SUM(quantidade),0)::int AS s FROM inclui WHERE nome_baralho=$1 AND nome_carta=$2', [baralho, carta]);
  const outrosBaralhos = await soma('SELECT COALESCE(SUM(quantidade),0)::int AS s FROM inclui WHERE nome_carta=$2 AND nome_baralho<>$1', [baralho, carta]);
  const demaisNoBaralho = await soma('SELECT COALESCE(SUM(quantidade),0)::int AS s FROM inclui WHERE nome_baralho=$1 AND nome_carta<>$2', [baralho, carta]);

  const total = somar ? atual + valor : valor;
  if (!Number.isInteger(total) || total < 1) throw new HttpError(400, 'A quantidade deve ser um inteiro a partir de 1.');
  if (outrosBaralhos + total > k.quantidade)
    throw new HttpError(409, `Você só tem ${Math.max(0, k.quantidade - outrosBaralhos - atual)} cópia(s) livre(s) de "${carta}".`);
  if (demaisNoBaralho + total > 99)
    throw new HttpError(409, `O baralho comporta no máximo 99 cartas (restam ${99 - demaisNoBaralho - atual}).`);

  await c.query('DELETE FROM inclui WHERE nome_baralho=$1 AND nome_carta=$2', [baralho, carta]);
  await c.query('INSERT INTO inclui (nome_carta, nome_baralho, quantidade) VALUES ($1,$2,$3)', [carta, baralho, total]);
}

app.post('/api/baralhos/:nome/cartas', rota(async (req, res) => {
  await tx(c => definirQuantidade(c, req.params.nome, String(req.body.nome_carta), Number(req.body.quantidade), true));
  res.status(201).json({ ok: true });
}));

app.put('/api/baralhos/:nome/cartas/:carta', rota(async (req, res) => {
  await tx(c => definirQuantidade(c, req.params.nome, req.params.carta, Number(req.body.quantidade), false));
  res.json({ ok: true });
}));

app.delete('/api/baralhos/:nome/cartas/:carta', rota(async (req, res) => {
  const r = await pool.query('DELETE FROM inclui WHERE nome_baralho=$1 AND nome_carta=$2', [req.params.nome, req.params.carta]);
  if (!r.rowCount) throw new HttpError(404, 'Essa carta não está no baralho.');
  res.status(204).end();
}));

/* ---------- Erros ---------- */

app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));
app.use((err, req, res, next) => {
  if (err.status) return res.status(err.status).json({ erro: err.message });
  const mapa = {
    P0001: corrigirTexto(err.message), // RAISE EXCEPTION dos triggers
    23514: 'Valor fora do limite permitido (por exemplo, mais de 99 cartas no baralho).',
    23503: 'A operação conflita com registros relacionados.',
    23505: 'Já existe um registro com esse nome.',
  };
  if (mapa[err.code]) return res.status(409).json({ erro: mapa[err.code] });
  console.error(err);
  res.status(500).json({ erro: 'Erro interno. Verifique se o banco está acessível.' });
});

const porta = process.env.PORT || 3000;
app.listen(porta, () => console.log(`Magicollection em http://localhost:${porta}`));

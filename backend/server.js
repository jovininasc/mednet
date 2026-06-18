const express = require('express');
const bodyParser = require('body-parser');
const solver = require('javascript-lp-solver');
const path = require('path');
const { Pool } = require('pg');

const app = express();

const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME || 'farmacia',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASS || 'postgres',
});

app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, '../frontend')));

// POST /resolver — aceita N variáveis e N restrições
app.post('/resolver', async (req, res) => {
    try {
        const body = req.body;
        const numVars = parseInt(body.numVars) || 0;
        const numRestricoes = parseInt(body.numRestricoes) || 0;
        const opType = body.opType === 'min' ? 'min' : 'max';

        if (numVars < 1 || numRestricoes < 1) {
            return res.status(400).json({ erro: 'Informe ao menos 1 medicamento e 1 restrição.' });
        }

        // Lê medicamentos e coeficientes da função objetivo
        const medicamentos = [];
        for (let j = 1; j <= numVars; j++) {
            medicamentos.push({
                nome: (body[`med_${j}`] || `X${j}`).trim(),
                lucro: parseFloat(body[`lucro_${j}`] || '0'),
                key: `v${j}` // chave interna sem caracteres especiais
            });
        }

        // Lê restrições
        const restricoes = [];
        for (let i = 1; i <= numRestricoes; i++) {
            const coeficientes = [];
            for (let j = 1; j <= numVars; j++) {
                coeficientes.push(parseFloat(body[`r_${i}_${j}`] || '0'));
            }
            restricoes.push({
                nomeDB: (body[`nome_r_${i}`] || `Restrição ${i}`).trim(),
                nomeModel: `r${i}`,
                limite: parseFloat(body[`limite_${i}`] || '0'),
                dir: body[`tipo_r_${i}`] === 'gte' ? 'gte' : 'lte',
                coeficientes
            });
        }

        // Monta o modelo para o solver
        const model = {
            optimize: 'obj',
            opType,
            constraints: {},
            variables: {}
        };

        restricoes.forEach(r => {
            model.constraints[r.nomeModel] = r.dir === 'gte' ? { min: r.limite } : { max: r.limite };
        });

        medicamentos.forEach((med, jIdx) => {
            model.variables[med.key] = { obj: med.lucro };
            restricoes.forEach((r, iIdx) => {
                model.variables[med.key][r.nomeModel] = r.coeficientes[jIdx];
            });
        });

        const resultado = solver.Solve(model);

        const solucao = {
            feasivel: resultado.feasible || false,
            bounded: resultado.bounded !== false,
            valor: resultado.result || 0,
            variaveis: medicamentos.map(m => ({
                nome: m.nome,
                valor: resultado[m.key] !== undefined ? resultado[m.key] : 0
            }))
        };

        // Persiste no banco (falha silenciosa — resultado ainda é retornado)
        let savedId = null;
        let aviso = null;

        try {
            const client = await pool.connect();
            try {
                await client.query('BEGIN');

                const problemaNome = medicamentos.map(m => m.nome).join(', ');
                const pRes = await client.query(
                    `INSERT INTO problemas (nome, tipo, resultado_valor, feasivel, bounded)
                     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
                    [
                        problemaNome,
                        opType.toUpperCase(),
                        solucao.feasivel ? solucao.valor : null,
                        solucao.feasivel,
                        solucao.bounded
                    ]
                );
                savedId = pRes.rows[0].id;

                const variavelIds = [];
                for (let j = 0; j < medicamentos.length; j++) {
                    const med = medicamentos[j];
                    const vRes = await client.query(
                        `INSERT INTO variaveis (problema_id, nome, coeficiente_objetivo, valor_solucao)
                         VALUES ($1, $2, $3, $4) RETURNING id`,
                        [savedId, med.nome, med.lucro, solucao.variaveis[j].valor]
                    );
                    variavelIds.push(vRes.rows[0].id);
                }

                for (let i = 0; i < restricoes.length; i++) {
                    const r = restricoes[i];
                    const rRes = await client.query(
                        `INSERT INTO restricoes (problema_id, nome, valor_rhs)
                         VALUES ($1, $2, $3) RETURNING id`,
                        [savedId, r.nomeDB, r.limite]
                    );
                    const restricaoId = rRes.rows[0].id;

                    for (let j = 0; j < medicamentos.length; j++) {
                        await client.query(
                            `INSERT INTO coeficientes_restricoes (restricao_id, variavel_id, valor)
                             VALUES ($1, $2, $3)`,
                            [restricaoId, variavelIds[j], r.coeficientes[j]]
                        );
                    }
                }

                await client.query('COMMIT');
            } catch (err) {
                await client.query('ROLLBACK');
                throw err;
            } finally {
                client.release();
            }
        } catch (dbErr) {
            console.error('Erro no banco de dados:', dbErr.message);
            aviso = 'Resultado calculado, mas não foi possível salvar no banco de dados.';
        }

        res.json({ id: savedId, resultado: solucao, aviso });

    } catch (err) {
        console.error('Erro no servidor:', err);
        res.status(500).json({ erro: 'Erro interno no servidor.', detalhe: err.message });
    }
});

// GET /historico — lista últimos 50 problemas resolvidos
app.get('/historico', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                p.id,
                p.nome,
                p.tipo,
                p.criado_em,
                p.resultado_valor,
                p.feasivel,
                p.bounded,
                (
                    SELECT COALESCE(
                        json_agg(json_build_object(
                            'nome', v.nome,
                            'coeficiente', v.coeficiente_objetivo,
                            'solucao', v.valor_solucao
                        ) ORDER BY v.id),
                        '[]'::json
                    )
                    FROM variaveis v
                    WHERE v.problema_id = p.id
                ) AS variaveis,
                (
                    SELECT COALESCE(
                        json_agg(json_build_object(
                            'nome', r.nome,
                            'limite', r.valor_rhs
                        ) ORDER BY r.id),
                        '[]'::json
                    )
                    FROM restricoes r
                    WHERE r.problema_id = p.id
                ) AS restricoes
            FROM problemas p
            ORDER BY p.criado_em DESC
            LIMIT 50
        `);
        res.json(result.rows);
    } catch (err) {
        console.error('Erro ao buscar histórico:', err.message);
        res.status(500).json({ erro: 'Erro ao buscar histórico.' });
    }
});

// GET /historico/:id — detalhe de um problema
app.get('/historico/:id', async (req, res) => {
    try {
        const id = parseInt(req.params.id);
        if (isNaN(id)) return res.status(400).json({ erro: 'ID inválido' });

        const pRes = await pool.query('SELECT * FROM problemas WHERE id = $1', [id]);
        if (pRes.rows.length === 0) return res.status(404).json({ erro: 'Problema não encontrado' });

        const vRes = await pool.query('SELECT * FROM variaveis WHERE problema_id = $1 ORDER BY id', [id]);
        const rRes = await pool.query('SELECT * FROM restricoes WHERE problema_id = $1 ORDER BY id', [id]);

        const cRes = await pool.query(`
            SELECT cr.valor, v.nome AS variavel, r.nome AS restricao
            FROM coeficientes_restricoes cr
            JOIN variaveis v ON v.id = cr.variavel_id
            JOIN restricoes r ON r.id = cr.restricao_id
            WHERE r.problema_id = $1
            ORDER BY r.id, v.id
        `, [id]);

        res.json({
            problema: pRes.rows[0],
            variaveis: vRes.rows,
            restricoes: rRes.rows,
            coeficientes: cRes.rows
        });
    } catch (err) {
        console.error('Erro ao buscar problema:', err.message);
        res.status(500).json({ erro: 'Erro ao buscar problema.' });
    }
});

app.listen(3000, () => {
    console.log('Servidor rodando em http://localhost:3000');
});

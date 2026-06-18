CREATE TABLE IF NOT EXISTS problemas (
    id SERIAL PRIMARY KEY,
    nome VARCHAR(200),
    tipo VARCHAR(10) CHECK (tipo IN ('MAX', 'MIN')),
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    resultado_valor NUMERIC,
    feasivel BOOLEAN DEFAULT FALSE,
    bounded BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS variaveis (
    id SERIAL PRIMARY KEY,
    problema_id INT REFERENCES problemas(id) ON DELETE CASCADE,
    nome VARCHAR(100),
    coeficiente_objetivo NUMERIC,
    valor_solucao NUMERIC
);

CREATE TABLE IF NOT EXISTS restricoes (
    id SERIAL PRIMARY KEY,
    problema_id INT REFERENCES problemas(id) ON DELETE CASCADE,
    nome VARCHAR(100),
    operador VARCHAR(2) DEFAULT '<=',
    valor_rhs NUMERIC
);

CREATE TABLE IF NOT EXISTS coeficientes_restricoes (
    id SERIAL PRIMARY KEY,
    restricao_id INT REFERENCES restricoes(id) ON DELETE CASCADE,
    variavel_id INT REFERENCES variaveis(id) ON DELETE CASCADE,
    valor NUMERIC
);

CREATE TABLE problemas (
    id SERIAL PRIMARY KEY,
    nome VARCHAR(100),
    tipo VARCHAR(10) CHECK (tipo IN ('MAX', 'MIN')),
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE variaveis (
    id SERIAL PRIMARY KEY,
    problema_id INT REFERENCES problemas(id),
    nome VARCHAR(50), -- ex: 'Analgésico'
    coeficiente_objetivo NUMERIC(10, 2) -- ex: 5, 8
);

CREATE TABLE restricoes (
    id SERIAL PRIMARY KEY,
    problema_id INT REFERENCES problemas(id),
    nome VARCHAR(50), -- ex: 'Materia A'
    operador VARCHAR(2) DEFAULT '<=',
    valor_rhs NUMERIC(10, 2) -- Valor do lado direito (ex: 8, 5)
);

CREATE TABLE coeficientes_restricoes (
    id SERIAL PRIMARY KEY,
    restricao_id INT REFERENCES restricoes(id),
    variavel_id INT REFERENCES variaveis(id),
    valor NUMERIC(10, 2) -- O peso da variável naquela restrição
);
Select *from  problemas;
Select *from variaveis;
Select *from restricoes;
Select *from coeficientes_restricoes;
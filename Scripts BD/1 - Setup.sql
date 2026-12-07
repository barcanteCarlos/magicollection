CREATE DATABASE magicollection;

\c magicollection;

CREATE TABLE carta (
	nome 		VARCHAR(50) PRIMARY KEY,
	edicao 		VARCHAR(50) NOT NULL,
	preservacao 	VARCHAR(2) NOT NULL 
			CHECK (preservacao IN ('M', 'NM', 'SP', 'MP', 'HP','D')),
	quantidade	INTEGER	NOT NULL DEFAULT 1 
			CHECK (quantidade >= 1)
);

CREATE TABLE baralho (
	nome 		VARCHAR(50) PRIMARY KEY,
	total_de_cartas INTEGER NOT NULL DEFAULT 0
			CHECK (total_de_cartas >= 0 AND total_de_cartas <= 99),
	incompleto	BOOLEAN NOT NULL DEFAULT TRUE,
	comandante	VARCHAR(50) NOT NULL,
	FOREIGN KEY (comandante) REFERENCES carta(nome)
);

CREATE TABLE cor (
	nome_carta	VARCHAR(50),
	cor 		VARCHAR(10)
			CHECK(cor IN ('branco','azul','preto','vermelho','verde','incolor')),
	PRIMARY KEY (nome_carta, cor),
	FOREIGN KEY (nome_carta) REFERENCES carta(nome)
	ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE inclui (
	nome_carta 	VARCHAR(50),
	nome_baralho	VARCHAR(50),
	quantidade	INTEGER NOT NULL DEFAULT 1,
	PRIMARY KEY (nome_carta, nome_baralho),
	FOREIGN KEY (nome_carta) REFERENCES carta(nome),
	FOREIGN KEY (nome_baralho) REFERENCES baralho(nome) ON DELETE CASCADE
);
CREATE OR REPLACE FUNCTION validar_limite_cores() RETURNS TRIGGER AS $$
BEGIN
	IF (SELECT COUNT(*) FROM cor WHERE nome_carta = NEW.nome_carta) >= 5 THEN
		RAISE EXCEPTION 'A carta % já possui 5 cores. Limite máximo atingido.', NEW.nome_carta;
    	END IF;
    	RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_limite_cores
BEFORE INSERT ON cor
FOR EACH ROW EXECUTE FUNCTION validar_limite_cores();

CREATE OR REPLACE FUNCTION verificar_limite_baralho() RETURNS TRIGGER AS $$
BEGIN
    	IF (SELECT COUNT(*) FROM inclui WHERE nome_baralho = NEW.nome_baralho) > 99 THEN
        	RAISE EXCEPTION 'O baralho % já possui 99 cartas.', NEW.nome_baralho;
    	END IF;
    	RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_limite_baralho
BEFORE INSERT ON inclui
FOR EACH ROW EXECUTE FUNCTION verificar_limite_baralho();

CREATE OR REPLACE FUNCTION verificar_quantidade_cartas() RETURNS TRIGGER AS $$
DECLARE
    	qtd_disponivel INTEGER;
    	qtd_em_uso INTEGER;
BEGIN
    	SELECT quantidade INTO qtd_disponivel FROM carta WHERE nome = NEW.nome_carta;
    	SELECT COALESCE(SUM(quantidade),0) INTO qtd_em_uso FROM inclui WHERE nome_carta = NEW.nome_carta;
    
    	IF qtd_em_uso >= qtd_disponivel THEN
        	RAISE EXCEPTION 'Você não possui cartas suficientes de "%". Quantidade em uso: %, Disponível: %', NEW.nome_carta, qtd_em_uso, qtd_disponivel;
    	END IF;
    	RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_verificar_quantidade
BEFORE INSERT ON inclui
FOR EACH ROW EXECUTE FUNCTION verificar_quantidade_cartas();

CREATE OR REPLACE FUNCTION atualizar_status_baralho() RETURNS TRIGGER AS $$
DECLARE
    	v_total INTEGER;
    	v_nome_baralho VARCHAR(50);
BEGIN
    	IF TG_OP = 'INSERT' THEN
        	v_nome_baralho := NEW.nome_baralho;
    	ELSIF TG_OP = 'DELETE' THEN
        	v_nome_baralho := OLD.nome_baralho;
    	END IF;

    	SELECT COALESCE(SUM(quantidade),0) INTO v_total 
	FROM inclui WHERE nome_baralho = v_nome_baralho;

    	UPDATE baralho
    	SET total_de_cartas = v_total,
        	incompleto = (v_total < 99)
    	WHERE nome = v_nome_baralho;

    	RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_atualizar_baralho
AFTER INSERT OR DELETE ON inclui
FOR EACH ROW EXECUTE FUNCTION atualizar_status_baralho();
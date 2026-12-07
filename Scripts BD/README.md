Ordem de execução para criação e configuração do BD, com o terminal aberto na página execute os comandos em ordem, lembrando que é necessário instalar o PostgreSQL e adicionar o psql ao path do Windows, a senha pedida é a mesma que vc criou no PostgreSQL:
psql -U postgres -h localhost -f "1 - Setup.sql"
psql -U postgres -h localhost -d magicollection -f "2 - Regras de negocio.sql"
psql -U postgres -h localhost -d magicollection -f "3 - Popular o banco de dados.sql"
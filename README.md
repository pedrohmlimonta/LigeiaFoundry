# Ligeia RPG — Sistema para Foundry VTT V13 e V14

Sistema **não-oficial** para o RPG de mesa **Ligeia**. Fichas de personagem,
habilidades, magias, equipamentos e traços — tudo em português, com as
mecânicas do livro e **compendia prontas** com o conteúdo do Livro de Regras.

---

## Instalação

### Manual

1. Localize a pasta de dados do seu Foundry (`Data/systems/`).
2. Extraia o conteúdo deste pacote para dentro dela, de modo que o caminho
   final fique assim:
   ```
   Data/systems/ligeia-rpg/system.json
   Data/systems/ligeia-rpg/module/...
   Data/systems/ligeia-rpg/templates/...
   ```
   (o `system.json` deve estar em `Data/systems/ligeia-rpg/`, não dentro de
   uma subpasta extra).
3. Reinicie o Foundry. Em **Game Systems**, "Ligeia RPG" deve aparecer.
4. Crie um Mundo usando o sistema **Ligeia RPG**.

### Atualizar de uma versão anterior

Substitua a pasta `Data/systems/ligeia-rpg/` inteira pelo novo conteúdo e
reinicie o Foundry.

---

## O que o sistema inclui

### Fichas
- **Personagem** e **NPC** (ApplicationV2), com:
  - Cabeçalho com retrato, nome, conceito e linha de identidade
    (raça, herança, vocação, carreiras, nação, organizações, nível).
  - **Atributos primários** (Força, Agilidade, Vigor, Mente, Percepção) em
    círculos clicáveis que **rolam 2d6 + atributo + dados de melhoria**.
  - **Atributos secundários** derivados automaticamente (Bloqueio, Esquiva,
    Conjuração, Iniciativa, Deslocamento, Carga…).
  - **Recursos**: PV, PM e Pontos Heroicos com máximos calculados.
  - Seções de **Habilidades, Magias, Equipamentos e Traços** com
    arrastar-e-soltar.
  - **Personalidade & Notas** (editor de texto rico).

### Tipos de Item
- **Habilidade** — níveis Básico/Avançado/Especial, pré-requisito, listas,
  ativação e slots (alvo/área/alcance/duração), descrições por nível.
- **Magia** — palavra arcana, círculo (Menor/Intermediária/Maior),
  conjuração, slots, descrição, peculiaridades e **metamagias**.
- **Equipamento** — categoria, peso, preço, notas; opção de **arma** que
  gera ataque derivado.
- **Traço** — origem (racial/herança/…), descrição; opção de ataque.
- **Definições**: **Raça, Herança, Vocação, Carreira, Organização** — cada uma
  carrega uma **lista de habilidades** concedidas. Vocação e carreira também
  concedem **PV e PM**.

### Sistema de efeitos (passivo / ativo)
Cada Item pode conceder **efeitos mecânicos** quando ativo:
- `dice` (+dados de melhoria), `bonus` (+resultado), `stat` (modifica valor
  derivado), `set` (define valor fixo), `damage`, `rd` (redução de dano),
  `autocrit` (crítico garantido na rolagem escolhida — os dados saem 6, e o
  crítico vem por consequência; mira a mesma lista do bônus de rolagem:
  todas, um atributo, uma categoria de ataque/defesa, uma palavra arcana,
  uma tipagem de arma, um item da ficha ou um tipo de criatura),
  `immune` (imunidade a
  tipo de dano, condição, circunstância ou item) e `info` (condição textual).
- O alvo de cada efeito pode ser um atributo, uma categoria de rolagem
  (ataque e defesa separados por corpo a corpo, distância e magia), uma
  tipagem de arma, uma palavra arcana, **resistir a uma condição** ou
  **outro item da ficha** (vale em todas as ações daquele item).
- **Passivo**: sempre ativo. **Ativo**: o jogador liga/desliga quando precisar.
- Cada efeito pode ser ligado/desligado individualmente.
- **Custos** de recurso (PM, PV, PV temporário, Heroico) por ativação/uso.

### Listas de acesso e custo de XP
- Raça/Herança/Vocação/Carreira/Organização concedem listas de habilidades.
- Habilidade **na lista** do personagem = custo de XP normal; **fora da
  lista** = custo **dobrado (×2)**.
- Painel de XP (gasto × disponível) e etiqueta de custo por habilidade.

### Economia de ações (opcional)
Desligada por padrão; liga-se em **Configurações → Opções do Sistema →
"Economia de ações"**. Com ela:
- Cada personagem tem por rodada **1 ação padrão, 1 de movimento, 1 simples,
  1 reação** e **ações livres à vontade**, tudo recuperado no **início do
  seu turno**.
- Cada ação de item e cada ativação de item pode **gastar** uma delas.
- Efeitos do tipo *Ações por rodada* **dão** (+1 simples) ou **tiram**
  (−1 movimento) ações enquanto estiverem ativos, e podem liberar a
  **corrida**. O alvo **Turno** soma de uma vez em todos os tipos — "+1
  turno" dá uma padrão, uma de movimento, uma simples e uma reação a mais.
  Vários efeitos **somam**, sem número máximo, e podem vir de
  um item ligado, de um efeito posto na ficha ou de uma ação que aplica o
  efeito **no alvo**. Uma ação concedida no meio do turno vale **na hora**:
  a ficha guarda quantas ações já saíram, não quantas restam, então o que
  chega depois entra no disponível imediatamente. O único limite por cima é
  o das condições (Imobilizado zera o movimento mesmo com bônus).
- O **gatilho de uma área ou aura** — reagir a quem entra nela ou inicia o
  turno dentro — **não custa ação nenhuma**: a ação paga para erguer a área
  e para sustentá-la, não para cada disparo.
- **Deslocamento**, nas mesmas cores do medidor do token: até o
  deslocamento (**verde**) custa a ação de movimento — ou a **padrão**, se a
  de movimento já tiver saído ou não existir, de modo que quem não tem como
  se mover ainda anda usando a ação principal. Passar do deslocamento
  (**amarelo**) cobra também a padrão: é o duplo deslocamento. Um efeito de
  **corrida** dispensa essa segunda cobrança. O que vale é o **acumulado do
  turno** — andar 5m e depois mais 6m com 9m de deslocamento cobra a de
  movimento no primeiro trecho e a padrão no segundo, não o preço inteiro
  duas vezes. Só é cobrado em combate, no turno de quem se move.
- O **medidor do token** deixa de ser régua e passa a mostrar o que dá para
  pagar: gastou a padrão, o amarelo some; gastou a de movimento, o verde
  some e a primeira faixa fica amarela (quem paga agora é a padrão); gastou
  as duas, não há faixa — e o movimento é **recusado**, não só pintado de
  vermelho. Com "Barrar ação sem a ação disponível" desmarcado, ele apenas
  avisa e deixa passar.
- **Paredes param o boneco — inclusive o do Mestre.** O token **encosta na
  parede e fica**, como já acontecia com os jogadores: nada é recusado e
  nenhum aviso aparece. Quem faz isso é o próprio Foundry; o que o sistema
  faz é tirar a dispensa que o Mestre tem por padrão ("Unconstrained
  Movement"), que era por onde a parede estava sendo atravessada. A opção de
  mundo *Paredes barram o token ao arrastar* (ligada por padrão) devolve a
  dispensa, para montar o mapa em paz. Quem está **Intangível** atravessa, e
  tem uma ação de movimento própria no HUD do token — ela só aparece com a
  condição e custa deslocamento como andar normal.
- **Barreira mágica.** Na janela de qualquer parede há a marca *Barreira
  mágica*. Para quem anda ela é uma parede como outra qualquer; o que ela
  acrescenta é barrar **quem atravessaria**: o teletransporte e a
  intangibilidade. É o único caso em que o movimento é recusado por inteiro,
  com um aviso dizendo o motivo — sem ele o token ficaria parado sem
  explicação. Vale também para o movimento das ações: um empurrão ou uma
  telecinese param nela, e o cartão diz que pararam. Porta mágica **aberta**
  é passagem; fechada, não.
- **O deslocamento não é barrado.** Passar do que a economia permite rende um
  aviso e a cobrança na chegada, nunca um boneco preso no lugar: andar pelo
  mapa é também conferir distância, reposicionar depois de um empurrão,
  arrumar a cena. O **rastro colorido** continua dizendo, a cada passo,
  quanto já foi gasto — verde dentro da primeira faixa, amarelo na segunda,
  vermelho além do que dá para pagar. A opção *"Barrar ação sem a ação
  disponível"* continua valendo para **ações**; o deslocamento ficou de fora
  dela de propósito. Paredes e barreiras mágicas são outra coisa e seguem
  barrando.
- **Só o arrastar do boneco é governado por isso.** O que uma AÇÃO move —
  teleporte, empurrão, puxão, deslocamento lateral, telecinese, arremesso,
  uma conjuração que reposiciona — não é barrado nem desconta deslocamento,
  por mais longe que leve. Quem paga por teleportar é a **ativação** da
  ação, na hora de usá-la: se ela custa uma ação que já saiu, ela não
  acontece — e aí não há movimento nenhum a barrar. O Mestre arrumando a
  cena também passa livre.
- **Condições limitam ações**: Atordoado, Inconsciente e Paralisado tiram as
  ações do turno; Imobilizado (e Agarrado) tira a de movimento; Pasmo (e
  Dominado) deixa só **uma ação por turno**. A tabela vive em
  `CONFIG.LIGEIA.conditionActions` e pode ser reescrita pela mesa.
- **Sustentação**: tudo o que precisa de ação para continuar de pé — um item
  ligado, uma área, uma aura, uma criatura conjurada, um efeito posto em
  alguém — deixa um **vínculo** na lista de Efeitos & Condições de quem
  sustenta. O vínculo cobra a ação **a cada turno**; sem a ação, ele cai e
  leva a coisa junto (a área sai do mapa, a criatura some da cena **e da
  iniciativa**, o item se desliga, o efeito sai da ficha de quem o recebeu).
  Para largar antes, basta desligar ou remover o vínculo — não há aba de
  concentração: o que o personagem está segurando está nos efeitos dele.

### Perguntar quanto gastar na ativação
Com **"Perguntar quanto gastar na ativação"** marcada, a ação abre uma caixa
pedindo um valor entre o **mínimo** e o **máximo**, e o que foi escolhido
entra como **@gasto** nas fórmulas de dano, cura, área, alcance e bônus na
rolagem (e na quantidade do que a ação conjura). O valor sai do recurso
escolhido — PM, PV, Sobrevida ou PH — somado ao custo fixo do mesmo recurso.

No recurso há também **Nenhum (só escolher o valor)**: a caixa pergunta o
valor do mesmo jeito e ele amplia o que estiver marcado, mas **nada sai da
ficha** — para quando o custo básico da habilidade, traço, magia ou
equipamento já paga qualquer valor. Sem recurso não há "o que o personagem
tiver", então o teto é o máximo da ação (vazio ou 0 = sem limite). O cartão
mostra o valor escolhido, marcado "sem gastar recurso".

### Escolher quais efeitos aplicar
Uma ação que concede vários efeitos tem a caixa **"Aplicar todos os
efeitos"**, ligada por padrão. Desligada, ao executar a ação uma caixa
pergunta quais efeitos entram desta vez — a escolha vale para todos os
alvos atingidos.

### Conjuração
Arraste para a ação as fichas (personagem, NPC ou veículo) que ela pode
invocar — a lista é um **cardápio**. Ao clicar no botão da ação, uma caixa
pergunta **qual** criatura conjurar (com uma só no cardápio, ela sai
direto). Sai **uma** por ativação: três lobos, nunca um lobo e um urso
juntos. A quantidade é fixa e vem do **número geral** da ação ou do número
próprio da criatura, conforme a caixinha "geral" da linha dela. Depois você
escolhe no mapa onde cada cópia aparece, dentro do alcance da ação, e, sendo
sustentável, **todas as cópias entram num vínculo só**.

Cada criatura conjurada ganha uma **ficha própria** em Atores, na pasta
*Conjurados* — três lobos são três fichas, com PV, condições e efeitos
independentes, sem um lobo ferido arrastar os outros. Quem conjurou recebe a
posse dela. A ficha é apagada quando a criatura é **dispensada** (o vínculo
foi solto, a ação faltou) ou quando ela **morre**; morrendo uma de três, as
outras duas continuam e o vínculo encolhe. Desmarcando "ficha própria", o
token é avulso e nenhuma ficha é criada.

### Conceder itens
Um efeito do tipo **Aplicar item** traz itens consigo: habilidades, traços,
equipamentos ou magias. Escolha esse tipo no efeito e a zona de arraste
aparece dentro dele, na ficha da ação. Quem for atingido recebe uma **cópia** de cada um, já pronta para
usar — uma habilidade de modo ativo chega ligada, porque quem a ligou foi o
efeito que a trouxe.

Enquanto o efeito estiver na ficha, o personagem pode usar esses itens.
Quando o efeito sair — pelo ✕, pela duração acabando, por uma dissipação —,
eles saem junto.

**A duração é a do efeito** — a mesma lista de sempre (rodadas, turnos, cena, horas,
dias, semanas, meses, anos, permanente), configurada uma vez só, no efeito.
Cada item tem apenas uma marca à parte: **permanente**, para ficar na ficha
mesmo depois que o efeito passar.

Uma ação que conceda itens **sem aplicar efeito nenhum** ganha um efeito só
para segurá-los, chamado *Item aplicado* — é preciso haver o que apagar para
o empréstimo acabar.

O item **aparece na ficha de quem recebeu** como qualquer outro, ao lado do
efeito que o segura. Uma habilidade concedida fica marcada como *concedida ·
0 XP*: ela **não cobra XP** de quem a recebeu, porque não foi comprada, foi
emprestada.

### Transformação
Arraste para a ação as fichas em que ela pode transformar o alvo — é um
cardápio, como o da conjuração. Ao executar, você escolhe numa caixa **em
qual** das formas o alvo vira (todos os atingidos viram a mesma). A ficha
nova é uma **cópia** da criatura, na pasta *Transformados*, com a posse de
quem era dono do personagem, e o token passa a ser o dela. A cópia nasce com
o efeito **Transformado em…** dentro: **apagar esse efeito devolve a ficha e
o token de antes** e a cópia some — e a duração em rodadas faz isso sozinha
quando chega a zero. Dá para levar os PV atuais para a forma nova.

### Redução de dano: vale a maior, não a soma
Proteções contra o **mesmo tipo de dano não se acumulam** — vale a maior. É a
regra do livro, na seção *Não Se Acumulam* da Sessão 2: *"Proteções contra um
mesmo tipo de dano não se acumulam, é aplicada a proteção com maior valor."*

| Você tem | Contra contundente | Contra corte |
|---|---|---|
| RD 2 contundente **e** RD 3 contundente | **3** (não 5) | 0 |
| RD 2 corte **e** RD 3 contundente | **3** | **2** |
| RD 2 geral **e** RD 3 contundente | **3** | **2** |

Tipos diferentes seguem cada um com a sua, porque a conta é feita uma vez por
tipo de dano. Uma RD **geral** (sem tipo, ou "todos") protege contra qualquer
dano e por isso entra na disputa do tipo que estiver sendo sofrido — ela
também é uma proteção contra aquele dano.

De **onde** a proteção vem não muda nada: habilidade, equipamento e efeito
aplicado na ficha disputam todos no mesmo lugar. **Dano Final** continua
atravessando tudo, e **vulnerabilidade continua somando** — o livro fala de
proteções não se acumularem, e fraqueza não é proteção.

**As exceções que acumulam.** Toda RD tem a caixa **Acumulativa**,
desmarcada por padrão: marcada, aquela RD **soma por cima** das outras,
venham de onde vierem. Ela existe no efeito de item, no efeito que uma ação
aplica, no efeito aplicado na ficha e no escalonamento. Nos efeitos **de um
item** há ainda **acumula no item**: aquela RD soma com as outras RD do
**mesmo item**, que vira uma proteção só; contra as de outros itens, vale a
maior.

> RD = a maior proteção entre as fontes + a soma das **Acumulativa**

| Você tem (contra corte) | RD |
|---|---|
| Armadura RD 2 **e** RD 1 *acumula no item* | **3** |
| essa armadura **e** escudo RD 2 | **3** (vale a maior) |
| tudo isso **e** magia RD 1 *Acumulativa* | **4** |
| dois itens, cada um com RD 2 *acumula no item* | **2** (itens diferentes) |

Uma Acumulativa negativa desconta (armadura rachada: −1), mas o total nunca
fica abaixo de 0.

### Efeitos condicionais
Qualquer efeito pode ganhar a caixa **condicional**: enquanto a circunstância
não acontecer, ele não pesa. A circunstância pode ser um **recurso** (PV, PM,
PH, sobrevida — por valor ou por porcentagem do máximo), um **atributo**, uma
**condição marcada**, um **item ligado** ou uma **ação de um item usada**, e
pode olhar quem carrega o efeito ou quem o aplicou. O mesmo desenho serve ao
item que **se liga sozinho** quando a circunstância acontece (e se desliga
quando ela passa, se você quiser).

### Item ligado com duração
No bloco **Custos para usar** de um item ativável, **Duração ligado** faz o
item **desligar sozinho** ao fim do prazo: em rodadas (contam no começo do
turno do dono), em turnos (contam cada vez que alguém age no combate) ou
pelo relógio do mundo (horas, dias, semanas, meses, anos). *Sem duração* é o
de sempre: fica ligado até alguém desligar.

O prazo começa quando o item **liga**, por qualquer caminho — o botão da
ficha, a ativação automática ou uma macro — e religar recomeça a conta. A
ficha do item mostra quanto falta enquanto ele está ligado. Ao acabar, o
item desliga como se você tivesse desligado à mão: o vínculo de sustentação
(se for sustentável) é solto, o encantamento que ele criou sai, o visual e a
aura apagam, e o chat avisa.

### Classificação dos efeitos e dissipação
Todo efeito se classifica em **dois eixos de polos opostos**, independentes
entre si: **positivo × negativo** e **mágico × natural** (ou nenhum dos
dois). Um efeito nunca é positivo e negativo ao mesmo tempo, nem mágico e
natural — mas pode ser *negativo e mágico*, como uma maldição, ou *negativo
e natural*, como um veneno. A classificação existe nos três lugares: efeito
de item, efeito que a ação aplica no alvo e efeito ativo na ficha.

É o que a **dissipação** lê. A regra de *anular efeitos* de uma ação ganhou
filtros de polaridade e natureza, que se combinam: "só negativos", "só
mágicos", ou "negativos **e** mágicos" — e segue valendo o modo (pelo nome,
por condição, os que eu apliquei, todos) e o limite de quantos saem. Com
**escolher** marcado, em vez de levar os primeiros que casarem, a ação
mostra numa caixa só os efeitos encontrados em **todos os alvos atingidos**,
agrupados por quem os carrega e com a classe de cada um, e você decide quais
anular — marcar além do limite solta o mais antigo.

### Aliado e inimigo são relativos a quem lança
A caixa **Inimigo** da ficha de NPC diz de que **lado da mesa** o ator está
— marcada, o lado inimigo; desmarcada, o lado do grupo, junto com os
personagens. Quem é inimigo de quem, porém, depende de **quem lança**.

Um goblin usando uma ação *só inimigos* acerta os personagens e os NPCs
aliados, e não os outros goblins: para ele, os inimigos são esses. O mesmo
feitiço na mão de um personagem acerta os goblins. Uma ação só precisa
existir uma vez para servir aos dois lados.

*Só aliados* é o espelho: atinge quem está do mesmo lado de quem lançou,
incluindo ele próprio quando a ação se inclui.

### Cone e linha não pegam quem lança
As duas formas **partem do token de quem age** — ele está na origem, e
estaria sempre dentro da própria forma. Por isso quem lança fica de fora da
mira de cone e de linha, sempre. O **círculo** é outro caso: ali estar no
meio é o ponto, e quem decide se a fonte é afetada é a opção *Afeta também
a fonte* da ação.

**Defesa de quem é atingido.** Ataque em **cone**, **linha** e **linha
livre**, como em área, aura e alvo único, mostra **Defesa do alvo** e
**Defesa alternativa (usa a melhor)**: cada criatura atingida rola a defesa
escolhida, ou a melhor das duas. Antes, cone e linha rolavam a defesa mas
ficavam presos na Esquiva, sem campo para escolher.

### Quem está em volta: cerco e aperto
Três tipos de efeito leem o mapa na hora da rolagem e contam **criaturas
adjacentes** — ao lado, em diagonal ou encostadas no corpo de um token
grande:

| Tipo | Conta |
|---|---|
| **Por aliados adjacentes ao alvo** | aliados colados no ALVO do ataque, sem contar quem ataca |
| **Por aliados adjacentes a você** | aliados colados em QUEM ROLA |
| **Por inimigos adjacentes a você** | inimigos colados em QUEM ROLA |

Cada um tem um **valor** e um **a cada**: o valor conta uma vez a cada tantas
criaturas, e a sobra não conta. *+1 a cada 2 aliados* dá +1 com dois ou três
ao redor e +2 com quatro; *+2 a cada 1* dá +2 por cabeça. Para uma
**penalidade**, o valor é negativo: *-2 a cada 1 inimigo* tira 2 por inimigo
em volta.

Como qualquer bônus, miram **todas as rolagens**, **um atributo** ou uma
**categoria** (ataque, defesa...), e existem nas duas formas: efeito do item
e efeito aplicável por uma ação.

Aliado e inimigo seguem a regra desta página: são relativos a quem rola. O
cartão de rolagem mostra de onde veio a soma — *+2 (cerco ao alvo: 3)*. Dois
tokens da mesma ficha não se contam, e quem não tem nenhum destes efeitos
não paga o custo da contagem.

### Encantamento que faz as ações do item aplicarem efeitos
Um encantamento comum mexe na **rolagem e no dano** das ações do item
encantado. Este faz outra coisa: as ações do item passam a **aplicar um
efeito em quem elas acertarem** — "esta espada agora envenena quem ela
atingir".

Como se monta, na ação que encanta:
1. No efeito que vai para o item, marque **"Encantar um item do alvo"**,
   como sempre.
2. No efeito que o item deve passar a aplicar, marque **"Aplicar pelas ações
   do item encantado"**. Pode ser **o mesmo efeito** do passo 1 — as duas
   caixas juntas querem dizer "este efeito encanta um item e é o que as
   ações dele passam a aplicar". Ele é um efeito aplicável comum, com todos os
   campos de sempre — tipo, alvo, duração, condição, resistência: a entrada
   é literalmente a mesma da ação, não uma cópia reduzida. Muda só **quem o
   aplica e quando**: ele não toca em quem a magia acertou, vai junto com o
   encantamento e passa a ser aplicado pelas ações do item.
3. Ao conjurar, abre a caixa com os **itens encantáveis do alvo** —
   equipamentos primeiro, e também magias, habilidades, traços e
   complicações, agrupados por tipo. Escolhido o item, o sistema pergunta
   **em quais ações** dele o efeito vale — também quando o item tem uma
   ação só, para você ver onde o encantamento vai agir. Sem marcar nenhuma,
   vale em todas (inclusive as que o item ganhar depois). Item **sem ação
   nenhuma** é encantado assim mesmo, com um aviso: os efeitos só passam a
   valer quando ele tiver uma.

**Desencantar** tira os efeitos das ações: eles moram no encantamento, não
dentro da ação. O ✕ na linha do encantamento (ou *limpar todos*) e as ações
voltam a aplicar só o que é delas. A linha mostra as ações escolhidas com o
nome que elas têm no item.

**Condição no alvo:** uma condição aplicada por ação — pela própria ou pela
de um item encantado — chega na ficha do alvo como **Condição: Abalado** (ou
a que for), editável ali. Até esta versão ela chegava marcada, mas a linha
do efeito mostrava "Bônus em Rolagem" vazio; efeitos já aplicados desse
jeito passam a aparecer certo sem precisar reaplicar.

**Encantar vários de uma vez:** o campo **"Itens encantados"**, que aparece
ao marcar *Encantar um item do alvo*, diz quantos o efeito alcança (aceita
fórmula). Com 1, a caixa é uma lista suspensa, como sempre. Acima disso ela
vira uma lista de marcar, limitada a esse número, e cada item escolhido
recebe o seu encantamento — com a pergunta de *quais ações* feita por item,
já que as ações de uma adaga não são as de um cajado.

**Duração do encantamento.** Por padrão é a do efeito que encanta:
rodadas, turnos, cena, hora, dia, semana, mês, ano ou permanente. O campo
**"Duração do encantamento"** (aparece ao marcar *Encantar um item do alvo*)
dá a ele uma duração **própria** — é o que você quer quando o mesmo efeito
também é o que as ações aplicam: a *Duração* do efeito passa a valer só em
quem a arma acerta ("Abalado por 2 rodadas"), e a do encantamento vale no
item ("a espada fica encantada por uma hora"). Quando ele expira, as ações
do item voltam ao que eram. A linha do encantamento no item sempre diz
quanto falta — inclusive "até o fim da cena" e "permanente", que antes
saíam em branco. Encantamentos **em turnos** passam a acabar (antes só os
de rodadas contavam).

**Usos.** O campo **"Usos"** limita quantas vezes o encantamento serve:
cada uso de uma ação do item **em que ele age** gasta um, e no zero ele
acaba, com aviso no cartão da ação. Vazio ou 0 = sem limite (só a duração
encerra); aceita fórmula. Duração e usos juntos: o que vier primeiro.
- **"Gastar: a cada uso da ação"** — usar a ação gasta, acertando ou não.
- **"Gastar: só quando acertar"** — gasta quando a ação acerta pelo menos
  um alvo (um ataque gasta um uso, mesmo pegando vários). Ação sem alvo
  nenhum não acerta ninguém, então não gasta nesse modo.

"Age nela" quer dizer: bônus na rolagem e no dano valem em todas as ações
do item; efeitos que as ações aplicam valem nas ações escolhidas ao
encantar. Disparos automáticos (aura, gatilho) **não** gastam uso, como
também não cobram ação. Desistir da ação (cancelar a rolagem, o custo ou a
escolha) também não.

**Dano de outros tipos.** O bloco **"Dano extra nas ações do item"** faz
as ações do item causarem, além do dano delas, parcelas com **tipo
próprio**: uma espada de corte encantada com "+2 Fogo" acerta 3 de corte e 2
de fogo. Cada parcela é um valor fixo (ou fórmula com @variáveis — o dano em
Ligéia nunca é em dados), com tipo, recurso (PV, ou dreno de PM/PH) e a
opção *Escalonado*, como o dano extra da própria ação. Imunidade, RD e
vulnerabilidade contam **por parcela**: contra uma salamandra imune a fogo
só o corte entra; contra RD 1 de fogo, o fogo entra com 1 e o corte inteiro.
O cartão mostra de qual encantamento veio cada parcela.
- Vale nas ações **escolhidas** ao encantar (a pergunta das ações aparece
  também quando o encantamento só leva dano) e só nas que **já causam
  dano** — encantar um cajado com fogo não faz o *Curar* dele queimar o
  aliado.
- Um efeito que encanta **só com dano** (sem modificador nem efeito que
  viaja) vai para o item mesmo assim, sem marcar nada em quem conjura.
- A linha do encantamento no item mostra o dano ("dano extra: +2 Fogo, +1
  Frio"). Encantamento só de dano também gasta usos nas ações em que age.

Os três jeitos de encantar têm usos, modo de gasto e dano extra:
- **Ação** ("Encantar um item do alvo"): duração própria, usos, gasto e
  dano extra no próprio efeito da ação.
- **Aba Efeitos da ficha** (o botão da varinha): usos, gasto e dano extra no efeito; a duração é a do
  próprio efeito, que segura o encantamento. Esgotados os usos, o efeito sai
  da ficha junto. Trocar de item ou apertar a varinha de novo **não** recarrega os
  usos gastos (e não duplica o encantamento).
- **Efeito de item marcado "encantar"** (ao ligar o item): a ficha do item
  ganha o bloco **"Encantamento que este item cria"** — duração (padrão:
  enquanto o item estiver ligado), usos, gasto e dano extra. Esgotado, o encantamento
  sai; desligar e ligar o item encanta de novo.

Cada efeito que as ações aplicam tem a **sua própria** duração no alvo,
como qualquer efeito aplicado.

Os efeitos do encantamento entram **depois** dos da própria ação na lista,
de propósito: a caixa de "quais efeitos aplicar" guarda índices, e inserir
no começo faria você escolher um e o alvo receber outro.

**Limpar todos:** o botão *limpar todos*, ao lado de "Encantamentos
recebidos" na ficha do item, tira todos de uma vez. Pergunta antes, porque
não dá para desfazer.

### Remover efeitos do alvo (dissipar, purificar, encerrar condição)
A ação pode tirar efeitos que já estão no alvo, antes de pôr os seus. Cada
regra diz **o que procurar** (todos, por nome, por condição, ou só os que
este personagem aplicou), **quantos** levar e, opcionalmente, **filtros de
classe**: só negativos, só mágicos, ou os dois juntos.

**Os filtros de classe só alcançam o que está marcado.** "Só negativos"
encontra um efeito quando a **polaridade dele** diz *negativo* — na ficha do
alvo, no seletor ao lado do efeito, ou na ação que o aplicou (campo
*polaridade* do efeito aplicável). Um efeito prejudicial na mesa mas sem
polaridade marcada **não** é alcançado: o sistema não adivinha.

Com **escolher** marcado, os efeitos encontrados em todos os alvos aparecem
numa caixa só e você decide quais anular, até o limite.

Quando uma regra não acha nada, o cartão **diz por quê** — "nenhum dos 3
efeitos de Tália está marcado como negativo", "Tália não tem efeitos ativos",
"a regra não diz qual nome procurar". Calada, uma dissipação que não acha
nada é indistinguível de uma quebrada.

### Escalonamento: o efeito que piora a cada falha
Um efeito que o alvo precisa resistir pode **escalonar**: a cada falha dele
na rolagem de início de turno para se livrar do efeito, os efeitos marcados
para aquela falha entram também.

A lista de escalonamento é uma lista de **efeitos comuns** — mesmos tipos,
mesmos alvos, mesmos campos, porque o editor é literalmente o mesmo da
ficha do item. O que cada um tem a mais é o campo **"falha nº"**, dizendo em
qual falha ele entra. Vários efeitos com o mesmo número entram juntos: é
assim que uma falha traz dois efeitos e a seguinte traz um.

O bloco aparece no efeito aplicável sempre que ele pede resistência, nos
dois lugares: na **ação do item**, onde o efeito é montado, e no **efeito já
aplicado**, na ficha do alvo — ali o Mestre ajusta o que o alvo já carrega, e
o bloco mostra quantas falhas ele já teve.

**As linhas se dobram.** Ao clicar em "+ efeito" a linha nasce aberta, com
todos os campos à mão. O **✓** minimiza, e ela vira uma linha de resumo com o
degrau, o que o efeito faz, a canetinha e o xis. A canetinha abre de novo.
Aberto ou fechado é estado de tela: não é gravado na ficha e não viaja para
lugar nenhum.

Pelo exemplo: o alvo falha a primeira vez e entram dois efeitos; falha de
novo e entra mais um. Ele fica com o efeito inicial e mais três.

**O escalonamento não depende da resistência.** O bloco aparece em qualquer
efeito aplicável, com ou sem a rolagem por rodada. O que a caixa
**"resistência por rodada"** decide é só uma coisa: se dá para usar um degrau
**acima de 0**. Sem ela não há falha a contar, então todo efeito escalonado é
degrau 0 — a modal nem mostra o campo, e um degrau maior guardado de antes é
trazido de volta para 0.

**Falha nº 0 entra junto com o efeito principal.** É a "falha nenhuma": o
efeito escalonado é aplicado no instante em que o principal pousa no alvo,
sem ele precisar falhar em nada. Serve para o que faz parte do efeito desde
o começo, mas que você quer manter separado — e a linha mostra *de imediato*
no lugar do número. Acrescentar um degrau 0 a um efeito que **já está** na
ficha do alvo também o aplica na hora, porque não há falha a esperar.

**Falhas além do último degrau não acrescentam nada** — se o maior degrau é
2 e o alvo falha cinco vezes, as três últimas só contam. E quando ele
finalmente passa na resistência, **tudo sai junto**: os efeitos escalonados
entram na mesma lista do efeito principal, carimbados com a falha de onde
vieram, e por isso valem como qualquer outro efeito enquanto ele durar e
desaparecem com ele.

### Duração em turnos
Ao lado de *Em rodadas* há agora *Em turnos*, em toda lista de duração.
A diferença é a unidade:

- **rodada** é a volta inteira da iniciativa, e desce no começo do turno de
  quem carrega o efeito;
- **turno** é a vez de uma criatura, e desce **toda vez que alguém age** —
  seja quem for. "3 turnos" acaba bem antes de "3 rodadas".

Serve para o que precisa durar pouco: um escudo que aguenta até alguém agir,
uma brecha que se fecha na vez do próximo.

### Recuperar ações
O efeito **Recuperação de recurso** ganhou, ao lado de PV, PM e Pontos
Heroicos, as quatro ações: *ação padrão (devolver)*, *de movimento*,
*simples* e *reação*. Ele **devolve o que já saiu** no turno, para ser usado
de novo — o valor diz quantas. Devolver numa ficha que não é sua passa pelo
Mestre, como todo o resto.

Isso é diferente de **Ações por rodada**, o tipo que já existia: aquele sobe
o **teto** da rodada (mais de uma ação padrão por rodada enquanto o efeito
durar, ou até um turno inteiro a mais), enquanto este mexe no que foi gasto.
Um dá uma ação nova; o outro perdoa a que você usou.

### Regeneração de recurso
Um tipo de efeito próprio, ao lado da Recuperação de recurso (que continua
igual): **Regeneração de recurso (+1 por rodada, não acumula)**. Escolhe-se o
recurso — PV, PM ou Pontos Heroicos — e não há valor a preencher: no começo
de cada turno do portador, aquele recurso volta **1 ponto**, sem passar do
máximo.

**Não acumula.** O que conta é haver ao menos uma regeneração ativa para o
recurso: com duas, três ou quantas forem de PV — de itens, de ações ou
postas na ficha —, volta 1 PV por rodada do mesmo jeito. Recursos diferentes
contam cada um o seu: uma de PV e uma de PM dão 1 de cada.

Existe nos três lugares (efeito de item, efeito que a ação aplica e efeito
na ficha) e nos degraus do escalonamento. Item desligado, efeito desligado
ou condicional que não vale não regeneram. Recurso já no máximo não gera
aviso no chat. A regeneração antiga de um efeito aplicado (a que soma um
valor por turno) segue somando como antes, à parte desta.

### Uma animação para cada ação (inclusive em cadeia)
Cada ação guarda a **sua** animação puxada do item: configure o item no
Automated Animations, puxe para uma ação; reconfigure, puxe para a outra. Na
hora de tocar, cada ação chega ao módulo com uma **origem própria**. O
módulo pula o alvo que já tem um efeito da mesma origem, e antes as ações do
mesmo item dividiam a origem do item: numa cadeia (Golpe → Explosão), a
segunda animação não tocava enquanto a primeira ainda estava no alvo. Agora
as duas tocam. A mesma ação repetida continua sendo a mesma origem, então
uma animação persistente dela não se duplica.

### Volume das animações
Dois controles, um dentro do outro:

- **na ação**, ao lado da escala da animação, uma barra que diz quão alto
  *aquela* animação toca;
- **na ficha**, na página de atributos logo abaixo de *Definições & Acesso a
  Listas*, o **volume geral** daquele personagem.

Os dois se multiplicam, então **o geral manda**: em zero, nenhuma animação da
ficha toca som, por mais alto que esteja o volume da ação. Ambos aparecem em
porcentagem, embora sejam guardados de 0 a 1.

O geral vale também para a **animação puxada do item** — inclusive o som
configurado na janela do Automated Animations, aquela do *Sound → File /
Volume*. Esse som não passa pelo nosso código: quem o toca é o próprio
módulo, lendo a configuração na flag do item. Então o sistema entrega a ele
uma **cópia** dessa configuração com os volumes já escalados — o item de
verdade nunca é alterado. Em zero, além do número, a caixa de som é desligada
e o arquivo sai da cópia, porque um volume 0 ainda faria o módulo carregar e
disparar o áudio.

A varredura procura o campo `volume` em qualquer canto da configuração, em
vez de caminhos fixos: o módulo guarda som na animação principal, na
secundária, na do alvo e em outros lugares, e esses caminhos mudam de versão
para versão — o nome do campo, não.

Ausência não é silêncio: uma ação sem volume gravado toca a 80%, e uma ficha
sem volume gravado vale cheia — só fica mudo quem foi posto em zero. Se a
versão do Sequencer instalada não souber receber volume, a animação toca como
antes, sem quebrar.

### Gatilho por rolagem
Uma ação pode ficar **à espreita de um resultado**: a caixa *"Disparar por
resultado de rolagem"* faz ela acontecer sozinha quando uma rolagem sai de um
lado do número. É o "quando a conjuração falha, a chama escapa" — o item
reage sem ninguém clicar.

O gatilho olha, nesta ordem:

| Campo | O que faz |
|---|---|
| **Rolagem** | que rolagem observar. Em branco, qualquer uma |
| **Quando for** | igual ou menor, menor, igual ou maior, maior, exatamente |
| **Valor** | o número; aceita fórmula com @variáveis |
| **Palavra arcana** | só quando a magia conjurada tiver aquela palavra. Em branco, qualquer magia |
| **Só vindo de magia** | uma rolagem de Força comum passa batido |
| **Qualquer item da ficha** | desmarcado (o normal), só dispara quando a rolagem sai **deste** item |
| **Disparar antes de resolver os efeitos** | desmarcado (o normal), a ação disparada acontece depois de a primeira se resolver inteira. Marcado, acontece logo após a rolagem e **antes de os alvos serem decididos** — é assim que ela consegue mudar o alvo da ação que a acordou, virando aura, área, o que for |

A ação disparada rola os dados dela, e esse resultado poderia acordar o mesmo
gatilho de novo: enquanto uma ficha está resolvendo um gatilho, ela não entra
noutro.

A mesma rolagem fica guardada na ficha, e com ela a **ativação condicional**
ganhou o tipo *"Resultado da última rolagem"*: um efeito pode valer enquanto
a última conjuração tiver saído 12 ou menos, do mesmo jeito que já valia com
PV abaixo da metade. A gravação só acontece quando alguém na ficha depende
dela — sem interessados, nenhuma rolagem escreve nada.

### Aleatório
A caixa **"Aleatório"** na ação tira a mira de quem usa. O que ela faz depende
do formato:

- **área, linha ou cone** — a forma cai num ponto **sorteado** dentro do
  alcance, sem clique nenhum;
- **alvo único** — o alvo sai no sorteio entre os que estão ao alcance;
- **vários pegos, um atingido** — a área seleciona todo mundo e o efeito sai
  em **um**, sorteado; o cartão diz de quantos ele saiu.

Quem conjurou fica de fora da urna: se ele está na lista de atingidos é
porque a ação já previa isso, e vale à parte do acaso. Só quando não há mais
ninguém o sorteio recai sobre ele.

O ponto sorteado é tirado **por área**, não por raio — sortear o raio
amontoaria os resultados perto do centro, porque há muito mais chão longe do
que perto.

### Reações ao ser atacado
Algumas ações não são usadas por vontade própria: elas esperam o ataque.
Quando o personagem vira alvo, o sistema abre uma caixa **na tela de quem
controla esse personagem** perguntando se quer gastar a reação com alguma
delas. São duas espécies, cada uma com a sua caixa no editor de ações:

| Caixa | O que faz |
|---|---|
| **Esta ação é uma defesa (reação)** | toma o lugar da esquiva ou do bloqueio; pode trocar o atributo da rolagem e essa mesma rolagem pode disparar os efeitos. Resolvida **depois** da rolagem, que ela precisa. |
| **Esta ação é uma reação ativável (não muda a defesa)** | não encosta na rolagem de defesa: acontece **antes** dela, a tempo de o que fizer já valer na defesa e no ataque — um escudo que some +1D, um passo que sai do alcance, uma redução de dano. |

Entre as duas caixas, no editor da ação, mora uma terceira — **"esta ação é
uma barreira"** — que não é uma reação e não pede nada de ninguém na hora:
ela é uma área que fica de pé esperando (ver *Barreira*, mais abaixo).

As duas reações custam obrigatoriamente uma reação — o seletor de custo é
imposto — e só uma é usada por ataque. Marcar as duas na mesma ação não cria uma terceira
espécie: a defesa manda. Não responder a tempo, ou fechar a caixa, é defender
normalmente: ninguém perde a defesa por não ter visto a pergunta.

Dois campos aparecem com a caixa de **defesa** marcada:

- **Rolagem da defesa** — com que atributo a defesa passa a ser rolada quando
  a reação é usada. Em branco, continua sendo esquiva ou bloqueio.
- **Esta rolagem também dispara os efeitos da ação** — marcada, o total da
  defesa é também o total *desta* ação: é ele que passa (ou não) na CD dos
  alvos dela e decide se os efeitos acontecem.

**Falhar na defesa é falhar na reação.** A reação de defesa *é* a rolagem de
defesa: perdendo-a, nada do que ela faria acontece — não teleporta, não apara,
não reduz dano nenhum. A reação é gasta de todo jeito, porque foi declarada e
usada; o cartão diz que a defesa falhou e que não saiu efeito. Isso vale só
para a reação **de defesa**: a **ativável** não é rolagem de defesa, acontece
antes dela e não depende desse resultado.

**A rolagem de defesa sempre acontece.** Numa reação de teleporte o
personagem se afasta do alcance, mas o ataque continua sendo resolvido contra
um número: a reação muda *com o que* se rola e *o que mais* acontece, não
*se* acontece.

**Os efeitos da reação acontecem antes de o ataque se concluir** — uma
redução de dano precisa estar de pé quando o dano for calculado, e um
teleporte precisa ter tirado o personagem dali antes de o acerto valer.

Um teleporte defensivo se monta assim: ação com *defesa* marcada, **Conjuração**
como rolagem da defesa, *esta rolagem também dispara os efeitos* marcada e um
efeito de teleporte. A mesma Conjuração defende do ataque e leva o
personagem embora.

A reação roda na máquina de quem reagiu — é a ficha dele que paga e o cartão
sai no nome dele. A reação é cobrada **uma vez só**, no mesmo ponto em que
qualquer ação paga o seu custo: dentro da própria ação, depois de ela poder
acontecer. Se a reação contra-atacar alguém que também tem reação, a
corrente para aí: ninguém reage em cima da própria reação.

### Visão e luz do token
Três tipos de efeito mexem no que o personagem **enxerga** e no que ele
**ilumina**:

| Tipo | Alvo | Valor | Extras |
|---|---|---|---|
| **Visão (alcance e modo)** | o modo de visão, ou *só o alcance* | alcance em metros | — |
| **Luz pessoal (tocha)** | a animação da chama | raio total (m) | raio médio, cor, intensidade da cor, velocidade e intensidade da animação, acender na área |
| **Impedir um modo de visão** | o modo proibido | — | — |

A lista de modos é a do **mundo**, não uma lista nossa: visão no escuro,
visão sísmica e o que qualquer módulo tiver registrado aparecem sozinhos. Um
efeito pode trocar o modo, esticar o alcance ou as duas coisas — com o
alcance em branco o modo troca e a vista fica como está, e com o alvo em *só
o alcance* a vista estica sem trocar o modo. Trocar o modo leva junto a
aparência dele, como faz o seletor da ficha de token: visão no escuro chega
em preto e branco, não colorida.

**A pilha.** Visão e luz são duas pilhas separadas — uma tocha não apaga a
visão no escuro. Em cada uma vale a camada **ativada por último**; ao
desligá-la volta a anterior que ainda esteja de pé, e assim por diante até os
efeitos passivos, que ficam no fundo. Sem camada nenhuma, o token volta
exatamente à configuração que tinha antes — ela é guardada no próprio token
na primeira alteração.

**O bloqueio.** Uma complicação que proíbe um modo vale contra tudo: a camada
que tentar usar o modo proibido é pulada inteira e a pilha segue descendo, e
nem a configuração original do token escapa. É assim que se faz o personagem
que enxerga só em preto e branco — uma complicação que *impede a visão
básica* e *dá a monocromática*: ele nunca mais volta à visão comum, nem ao
perder os outros efeitos.

**Escuridão.** A caixa *escuridão* inverte a fonte: em vez de iluminar, ela
apaga — bloqueia a luz e a visão de quem está dentro, e as bordas dela barram
a vista como paredes. Vale tanto na luz pessoal quanto na de área, e a lista
de animações passa a ser a de escuridão (uma animação de luz numa fonte
negativa é simplesmente ignorada pelo Foundry). A **prioridade** resolve a
sobreposição entre uma luz e uma escuridão: ganha a maior, e no empate ganha
a escuridão.

**Luz na área.** Um efeito de luz com *acender na área* marcada não vai para
quem foi atingido: acende no **centro da área** e cria, na ficha de quem a
acendeu, um efeito que a segura. É esse efeito que manda — enquanto ele
estiver lá, a luz fica; quando sai, por tempo, por dissipação ou porque
alguém o desligou, ela se apaga. Desligar o efeito basta: não precisa
removê-lo.

A **mancha da área não fica**: se a área não tiver mais nada a fazer com
ninguém, o círculo some do mapa assim que a luz acende — o que importa ver é
a tocha no chão, não o desenho por baixo dela. E uma área que só ilumina não
dispara nada por turno: quem começa o turno em cima dela não recebe ação
nenhuma, porque a luz foi acesa quando a área nasceu e não é algo que
aconteça a quem passa por ali.

Num círculo a luz nasce no centro. Num cone ou numa linha, no meio do
alcance, na direção da forma — o "centro" de um cone é a ponta onde está
quem conjurou, e a luz ali não iluminaria nada à frente. Quando a área some — por tempo, por dissipação ou pela mão do
Mestre — a luz some junto. Jogador não tem permissão para criar luz de cena,
então o pedido passa pelo Mestre; se nenhum estiver conectado na hora em que
a área acaba, a luz é recolhida na próxima vez que um Mestre abrir a cena.

### Equipamentos no chão
Um equipamento largado no mapa vira um **token com o ícone dele**. Por baixo
há uma ficha avulsa do tipo *objeto* que carrega o equipamento como item —
pegá-lo do chão é, literalmente, mudá-lo de ficha. Como token, ele é alvo de
tudo: telecinese e teleporte o movem, ações o atingem, dano o quebra.

**Largar.** Pelo botão da seta para baixo na linha do equipamento, ou arrastando o
equipamento da ficha para o mapa. O alcance é a sua **Força em metros** — o
círculo aparece no mapa e o clique fora dele não vale; no arraste, a
distância é conferida do mesmo jeito. O equipamento só sai da ficha depois
que o token existe: se a criação falhar, ninguém perde nada.

**Dureza.** Cada equipamento tem a sua, escolhida na ficha dele — o material
não entra na conta, a tabela do livro é só referência (papel, obsidiana e
vidro 2; couro comum, madeira comum e ossos 3; madeira ferro e pedra 4;
couro de dragão, metal comum e mithral 5; adamante 6). No chão, é com ela
que o equipamento se defende: **2d6 + dureza, sempre**, mesmo que a ação que
o atingiu mande rolar outra coisa — não há esquiva nem bloqueio num objeto
parado, nem reação. Cada acerto com dano tira **1 ponto**; em 0 ele quebra, e
o token e a ficha avulsa somem com ele.

**Pegar.** **Botão direito** no equipamento: no HUD aparece uma **mão**, no
topo da coluna da direita, branca e com a mesma cara dos outros controles
(nada fica desenhado sobre o item no mapa). Se o HUD se redesenhar, a mão
volta sozinha. O HUD do que está no chão abre para todo mundo — para quem não é o
Mestre, ele mostra só a mão.

- **Jogador:** o equipamento vai para a **ficha dele que está ao lado** (a do
  personagem dele, se estiver); com mais de uma ficha sua ao lado, uma caixa
  pergunta qual. Sem nenhuma ao lado, um aviso pede para chegar perto.
- **Mestre:** uma caixa lista as **fichas ao lado do equipamento** e ele
  escolhe quem recebe.

Ao entrar no inventário, o equipamento **sai do mapa** — token e ficha
avulsa —, para não haver dois. Se a ficha não aceitar, nada some do chão.

Um equipamento no chão **não entra em combate**: um Ctrl+A seguido de
"adicionar ao combate" ignora o que é tralha do mapa.

**A ficha dele é a do equipamento.** Abrir o que está no chão — duplo clique
no token, o HUD ou a barra lateral — abre a **ficha do equipamento**, a mesma
que ele tem dentro da ficha de um personagem, e não uma ficha de criatura. O
que se muda ali muda o equipamento que está no chão (é ele que vai para a mão
de quem pegar), e o nome e a imagem acompanham no token do mapa.

### Anti-magia
A caixa **"Anti-magia"** numa ação não cria um efeito novo: faz o que a ação
já faz passar a valer **contra a magia**, na forma que ela já tem — área,
área de inimigos, área de aliados, linha, cone.

Ao ser colocada, a zona:

- **desfaz** as áreas mágicas dentro dela — e, com elas, a emanação que
  seguravam;
- **apaga** a luz e a escuridão **conjuradas** que estiverem ali, mesmo as
  que já não dependem de área nenhuma. O caminho é pelo vínculo: o efeito que
  segura a luz sai da ficha de quem a acendeu, e a luz se apaga em seguida —
  o mesmo caminho de quando o prazo vence. Luz que não veio de magia fica
  onde está;
- **impede** magia ali enquanto durar: nenhuma magia é conjurada de dentro
  da zona nem sobre ela, e quem está lá dentro não é alcançado por magia.

O que conta como magia é a **origem**, não a aparência: uma ação é mágica
quando o item que a carrega é uma magia. Toda área posta por uma magia nasce
marcada, e é essa marca que a anti-magia procura — por isso ela sabe
diferenciar um muro de pedra conjurado de um muro de pedra construído. Uma
flecha atravessa a zona sem perceber que ela existe.

A magia é barrada **antes** de a área ser colocada e antes de qualquer custo:
barrar depois já teria gasto a mana.

As reações de defesa também sabem disso. O campo **"Serve contra"** aceita
*qualquer ataque*, *só contra magia* ou *só contra o que não é magia* — um
escudo arcano nem é oferecido contra uma flecha, e a caixa de pergunta diz
quando o que vem é uma magia.

### Conjurar equipamentos
No editor de ações, ao lado da conjuração de criaturas, há a de
equipamentos: arraste os equipamentos para a zona, diga quantos saem (número
geral ou próprio de cada um), quanto duram e **onde aparecem**:

| Onde | O que acontece |
|---|---|
| **Na minha ficha** | o equipamento nasce com quem conjurou |
| **Na ficha do alvo** | vai para quem a ação atingiu |
| **No chão** | você escolhe o ponto no mapa, dentro do **alcance da ação**, e ele vira um token como um equipamento largado |

O que é conjurado carrega a duração consigo. Vencido o prazo, some sozinho —
da ficha onde estava ou do mapa, conforme onde nasceu.

**Na hora de usar**, a ação faz uma de três coisas:

| Escolha | O que acontece |
|---|---|
| **Sai tudo o que está na lista** | o de sempre: um de cada entrada ativa, sem perguntar |
| **Escolher apenas 1** | uma caixa pergunta **qual** equipamento conjurar |
| **Escolher vários** | uma caixa pergunta **quais** — marque quantos quiser |

Com uma opção só no cardápio, ela sai direto, sem caixa. Cada escolhido sai
na quantidade dele (o número geral ou o próprio da linha).

**Conjuráveis.** Como o 🐾 nas fichas de criatura, o botão da **varinha no
topo da ficha** de um equipamento o marca como **conjurável** (o Mestre ou o
dono). Como os ícones do menu, ele é branco: apagado, um branco fraco; aceso, branco
cheio — tanto um da barra lateral de Itens quanto um que está
dentro da ficha de alguém (a caixa mostra de quem é). Cópias iguais, com o
mesmo nome e imagem, aparecem uma vez só. Uma ação com
**"Oferecer os equipamentos conjuráveis"** marcada põe todos eles no
cardápio, ao lado dos arrastados para ela — e aí a escolha é sempre na hora
(apenas 1 ou vários). Os conjuráveis aparecem **onde** a ação mandar (na sua
ficha, na do alvo ou no chão), com a duração dela e o número geral; um
equipamento que também esteja na lista arrastada usa a configuração da linha
dele. Os de compêndio não têm o botão: importe antes de marcar.

### Bônus em um item (e numa ação dele)
O alvo **"Item desta ficha"** dá o efeito às ações de um item. O campo ao
lado aceita duas coisas:

- o **nome** do item, que sobrevive a cópias entre fichas — a espada continua
  reconhecida na ficha nova, onde o id é outro;
- o **código** do documento, que o *Copiar UUID* do Foundry entrega
  (`Actor.RVYdEOCb3Y5SoUsy.Item.p78bWPk7eoIYgqd1`) — e o *Copiar id* também
  serve. O código aponta para um item só, mesmo que existam dois com o mesmo
  nome na ficha. Um UUID copiado de outra ficha ainda casa, pelo id do item
  no fim dele.

O campo **"ação"** ao lado restringe o efeito a UMA ação do item, pelo nome
dela. Em branco, vale em todas. Os dois níveis somam: um bônus no item
inteiro mais um na ação específica valem juntos naquela ação, e só o primeiro
nas demais.

Vale para tudo que o alvo de item aceita — bônus, dados, dano, crítico,
rerrolagem — e existe nas três telas: no efeito do item, no efeito aplicável
de uma ação e na linha de efeito aplicado da ficha.

### Emanações
Uma ação de área ou aura pode deixar a área no mapa e reaplicar-se a quem
iniciar o turno dentro dela. Além disso, um **efeito do tipo Emanação** cria
uma aura em volta de quem o carrega: o valor do efeito é o raio, e o texto ao
lado nomeia a ação que a aura dispara a cada turno (vazio = só o círculo). A
aura nasce quando o efeito fica ativo e some quando ele sai.

### Barreira
A caixa **"esta ação é uma barreira"**, logo abaixo da de defesa, faz a área
da ação ficar **entre o golpe e quem está dentro dela**. Quem ataca alguém lá
dentro rola **uma vez só**, e esse mesmo total precisa vencer duas coisas, em
ordem: primeiro a rolagem da barreira e, se passar, a defesa do alvo. Falhando
na barreira, o ataque para ali — o alvo nem chega a se defender, porque o
golpe não chegou nele.

A rolagem da barreira é de **quem a ergueu**, nunca do alvo:

| "Refazer a rolagem de ataque a cada vez" | A barreira vale |
|---|---|
| desmarcada (padrão) | o total rolado quando ela subiu, congelado |
| marcada | uma rolagem nova de quem a ergueu, a cada ataque que chega |

O alvo, de um jeito ou de outro, rola a defesa dele normalmente — o que muda
é só o número da casca.

**Quem ela protege** sai de três caixas, logo abaixo da marcação de barreira:

| Caixa | A casca defende |
|---|---|
| Protege todos | todo mundo que estiver dentro |
| Protege só aliados | só os aliados de quem a ergueu |
| Protege só inimigos | só os inimigos dele — a jaula que protege quem está presa nela |

Elas **somam**: aliados + inimigos dá no mesmo que todos, e nenhuma marcada
também vale como todos (uma casca de pé sem defender ninguém seria só enfeite
caro). O lado é relativo a **quem ergueu** a barreira.

Essas caixas são separadas do **filtro de alvos da área**, de propósito: o
filtro diz quem a *ação atinge*, as caixas dizem quem a *casca defende*. Dá
para a área machucar quem entra e a casca proteger quem já estava dentro.

A barreira precisa de **emanação contínua** marcada: sem área não há casca.
Quem está dentro junto com o alvo **não** é barrado — de dentro não há casca
entre os dois. Havendo mais de uma barreira entre o golpe e o alvo, o ataque
precisa vencer todas.

### Empurrar para fora da área
Fica no bloco **Move tokens**, em *Tipo*, ao lado de Empurrar, Puxar, Lateral,
Telecinese e Teleporte — é um jeito de mover, não um efeito. Quem é afetado é
posto **para fora** da área que a ação criou, pelo caminho mais curto: num
círculo, pela reta que sai do centro; num cone ou numa linha, pelo lado. Nesse
tipo o campo de distância vira **folga além da borda** (0 = encostado nela, do
lado de fora), e o "quem se move" vale como nos demais — dá para o próprio
conjurador sair da área que acabou de criar.

A ação precisa ter uma área: modo área, aura, cone ou linha (ou emanação
contínua). Sem isso o sistema avisa e não move ninguém.

Quando o empurrão vem do gatilho **"ao entrar"** de uma emanação, quem decide
que o alvo entrou é o gatilho, e o empurrão parte do **ponto em que ele o
viu** — não reabre a pergunta. Foi por reabri-la, instantes depois, que um
alvo recém-entrado aparecia no cartão como "já estava fora".

> O mesmo existe também como **tipo de efeito** ("Empurrar para fora da área",
> ao aplicar), para quem quiser o empurrão como um entre vários efeitos
> aplicados. Os dois fazem a mesma coisa; o do bloco de movimento é o caminho
> normal.

Juntando-o a uma emanação contínua com gatilho **"ao entrar"**, a área vira
intransponível: cada entrada empurra de novo, e ninguém consegue ficar lá
dentro. Serve de aura de repulsa, de muro de vento, de campo que não deixa
ninguém encostar.

**Parede segura o empurrão.** Havendo uma entre o alvo e a saída, ele para
nela em vez de atravessá-la — e nesse caso continua dentro da área, porque
pedra é pedra. O cartão da ação diz quantos metros ele andou e se parou numa
parede.

### Ficha em PDF, no layout do livro
**Desligada por enquanto.** O botão saiu das duas fichas, e com ele o estilo
e a ligação na ficha. O que monta o documento continua no repositório, em
`module/helpers/sheet-pdf.mjs`, intacto e coberto pela bancada: para
religar bastam o `import` de `exportarFichaPdf` na ficha, a entrada
`exportPdf` nas ações e o botão nos dois templates.

### Moedas e o preço dos equipamentos
A bolsa fica no topo dos **Equipamentos**, com as quatro peças: **PL** platina,
**PO** ouro, **PP** prata e **PC** cobre. Cada uma vale dez da seguinte —
1 platina = 10 ouro = 100 prata = 1000 cobre — e ao lado aparece o que a
bolsa soma.

Cada equipamento tem um **Custo** nessas mesmas quatro peças. Arrastá-lo para
a ficha cobra o custo da bolsa **com troco**: pagar 5 PP com uma peça de ouro
deixa 5 PP na bolsa, sem ninguém precisar trocar moeda à mão. Com a
quantidade acima de 1, cobra-se o preço vezes a quantidade, e a linha do
equipamento mostra "5 PO cada · 1 PL 5 PO".

**Custo zero é um preço**: um equipamento de graça não cobra nada e não avisa
nada. E quando falta dinheiro, o equipamento **entra sem ser cobrado**, com um
aviso dizendo quanto faltou — a bolsa nunca fica negativa, e um Mestre que
esteja dando o item de presente não é barrado por isso. Apagar o equipamento
da ficha **não** devolve o dinheiro (jogar fora não é vender); a bolsa é
editável à mão para quando a mesa decidir o contrário.

### PV e PM da vocação e da carreira
A **vocação** sempre concedeu **Bônus de PV** e **Bônus de PM**; a **carreira**
agora concede do mesmo jeito. Os dois campos estão na ficha dela, logo abaixo
da descrição. O que está ali entra no máximo assim que a carreira entra na
ficha e sai junto com ela — tirá-la devolve o máximo ao que era, e quem
estiver acima do novo máximo é aparado na hora.

As duas **somam**: uma vocação de +3 PV com uma carreira de +2 PV dá +5 PV,
não o maior dos dois. Os campos aceitam **fórmula com @variáveis**, como os
demais campos numéricos — `@nivel`, por exemplo, faz a carreira render mais
conforme o personagem sobe — e um valor **negativo** é respeitado, para a
carreira que cobra o seu preço em carne.

Raça, herança e organização seguem sem esses campos: deslocamento é assunto
da raça, e quem não concede PV/PM não mostra campo que não usa.

### Descanso
O botão **Descansar** da ficha pergunta o local e leva 8 horas. Num local
**apropriado** recupera PV igual ao **Vigor** (limitado pelo nível de
ferimento), PM igual à **Mente** e **todos** os Pontos Heroicos. Num local
**inapropriado** (sem cama, colchão, peles ou ao menos um saco de dormir)
recupera **metade** de cada um, arredondando para baixo: metade do Vigor,
metade da Mente e metade do **total** de Pontos Heroicos.

O que se recupera **soma** ao que você já tem e para no máximo: nível 6 com
1 Ponto Heroico, descansando mal, recupera 3 e fica com 4 (antes o sistema
dava metade do que faltava e parava em 3). Quem estiver acima do máximo, por
um bônus temporário, não perde nada ao descansar.

### Nível pelo XP de progresso
O nível **não se digita**: ele sobe sozinho quando o XP de progresso cruza
cada marca da tabela — **100** para o 2, **210** para o 3, **330** para o 4,
**460** para o 5 e **600** para o 6. Passado o último degrau o nível para,
mas o XP não: ele continua somando sem teto, só não muda mais o nível. A
ficha mostra quanto falta para a marca seguinte, ou "nível máximo" no topo.

O campo do nível fica **travado para o jogador** e aberto para o Mestre —
que pode corrigi-lo à mão quando precisar. A correção vale até o XP mudar de
novo: é o XP que manda. Um jogador que tente mexer no nível por outro
caminho recebe o valor de volta com um aviso.

(O campo que antes se chamava "XP total" agora se chama **XP de progresso**.
É o mesmo campo, com o mesmo conteúdo: só o nome mudou, nada a migrar.)

### Três bolsos de XP
O personagem gasta de três lugares, cada um com a sua regra:

| bolso | de onde vem | fora das listas | lista de progressão |
|---|---|---|---|
| **XP de progresso** | o XP da ficha, que também dá o nível | dobro | normal |
| **XP de criação** | 60 + o que as **complicações** dão, **fora** do XP de progresso | dobro | **dobro** |
| **XP da raça** | o que a raça carrega (humanos, elfos…) | **normal** | normal |

Os 60 da criação de personagem não entram no XP de progresso: são um bolso à
parte, que se gasta como XP de progresso. As **complicações** engrossam esse
bolso, e só ele — o XP que elas concedem é XP de criação: não faz o
personagem subir de nível nem serve para comprar mais tarde. A complicação
tem **um** valor de XP, não três: não existe complicação avançada, e a ficha
dela não pede nível. Complicações de mundos anteriores são convertidas para
o valor que o nível delas concedia, então nenhuma conta muda.

O da raça **nunca** custa o dobro, mesmo fora de todas as listas — e,
esgotado, o custo volta ao normal, porque a compra seguinte sai de outro
bolso. Os dois multiplicadores não se multiplicam: uma
habilidade de progressão e fora da lista, paga na criação, custa o dobro, não
o quádruplo.

**Duas listas na vocação.** A de sempre, e a **Lista de Progressão**. A de
progressão dá acesso como a outra — o que está nela nunca é "fora da lista" —
mas custa o dobro quando pago com o XP de criação. A mesma habilidade,
comprada mais tarde com XP normal, custa o preço de sempre.

**Habilidades-chave.** As habilidades-chave da vocação entram na ficha com
ela, e só o nível **Básico** delas é de graça. **Avançado** e **Épico** custam
o preço normal, como os de uma habilidade **da lista** do personagem: a
chave conta como da lista mesmo que não esteja em nenhuma, então nunca dobra
por "fora da lista". Subir uma chave para Avançado pergunta o bolso como
qualquer subida; a linha dela mostra "chave · 0 XP" enquanto está no Básico
e "chave · 40 XP" (por exemplo) depois. Sem a vocação na ficha, a habilidade
deixa de ser chave e custa como qualquer outra.

**Subir de nível é uma compra.** Do Básico para o Avançado, e do Avançado
para o Épico: custa o preço **cheio** daquele nível, e sai de um bolso
escolhido na hora, pela mesma caixa do arraste. Os níveis **somam**: uma
habilidade que custa 10 no Básico e 30 no Avançado custa 30 para subir, e 40
no total. Cada degrau guarda o seu bolso, então o Básico pago na criação e a
subida paga com XP de progresso seguem cada um a sua regra — o que importa
nas habilidades de progressão, que dobram na criação e não dobram depois.

**Descer de nível devolve.** Voltar do Épico para o Avançado, ou do Avançado
para o Básico, devolve **exatamente** o que aquele degrau custou, **ao mesmo
bolso** que o pagou: subiu com XP de raça, recebe XP de raça de volta. Um
nível de cima mais barato que o de baixo não devolve nada — não há como
ganhar XP subindo.

**Heranças também se pagam.** Arrastar uma herança para a ficha gasta o
custo dela em **XP de criação**, e só nesse bolso: nenhum outro XP compra
herança, então não há caixa de escolha — o custo sai da criação e um aviso
diz quanto restou (ou que o bolso ficou negativo). O custo fica na ficha da
herança, aceita fórmula, e vazio ou 0 significa de graça. Tirar a herança da
ficha devolve o XP, como tudo o mais aqui.

**A compra é o arraste.** Ao arrastar uma habilidade para a ficha, uma caixa
pergunta com qual XP pagar, mostrando o custo em cada bolso e o que sobra
depois. Só aparecem os bolsos que ainda têm com que pagar: se um acabou, ele
não entra na lista; se sobra um só, não há caixa nenhuma — a compra é feita e
um aviso diz de onde saiu. O bolso fica gravado na habilidade, e o seletor na
linha dela deixa trocar depois, recalculando o custo pela regra do bolso novo.
O painel de XP mostra os três lado a lado; o da raça só aparece quando a raça
carrega algum.

### Tipos de criatura
Toda ficha diz **o que ela é**: Aberração, Besta, Construto, Dragão,
Extraplanar, Fada, Fera, Inseto, Gigante, Humanoide, Morto-Vivo ou Planta.
Personagens e NPCs nascem **humanoides**; o campo fica na linha de
identidade e muda para o que for.

Com isso, um efeito pode mirar um tipo como já mira uma palavra arcana ou
uma tipagem de arma — **"Criatura — Morto-Vivo"** (ou "Criatura (qualquer
tipo)") aparece nos mesmos seletores de alvo, nos três lugares de efeito:
efeito do item, efeito que a ação aplica e efeito ativo na ficha.
Penalidade é o mesmo campo com valor negativo: −1 contra fadas se escreve
com valor −1.

O bônus vale nos dois sentidos: para **acertar** aquele tipo e para **se
defender** dele. Esquivar, bloquear ou resistir a um efeito de um
morto-vivo recebe o mesmo "+2 contra mortos-vivos" que atacá-lo recebe.

**Humanoide de quê.** Todo alvo de criatura aceita, ao lado, uma **raça ou
herança**: "Criatura — Humanoide" com *elfo* escrito ao lado só vale contra
humanoides élficos, e *celestial* funciona igual, venha de raça ou de
herança. Vazio vale para o tipo inteiro, e os dois somam — um efeito contra
humanoides e outro contra elfos rendem os dois contra um elfo.

O **dano** conta criatura por criatura — "+2 contra mortos-vivos" rende os
+2 em cada morto-vivo atingido e nada nos outros. A **rolagem** é uma só
para o ataque inteiro, então o bônus vale quando **todo o outro lado é do
mesmo tipo**: três mortos-vivos recebem, dois mortos-vivos e um humano não.
O alvo "qualquer tipo" soma junto do específico e vale sempre que houver
alguém do outro lado. O cartão da rolagem diz contra quem o bônus valeu.

### Durações
Onde houver duração, há a mesma lista: **rodadas**, **até o fim da cena**,
**horas**, **dias**, **semanas**, **meses**, **anos** e **permanente** — mais
a quantidade ao lado (3 com "dias" são três dias; cena e permanente não
pedem número). Vale para o efeito que uma ação aplica, o efeito já na ficha,
a **emanação** (área ou aura contínua), cada **criatura conjurada**, a
**transformação** e o **encantamento** gravado num item.

As rodadas descontam no combate, como sempre. As durações de tempo contam no
**relógio do mundo** do Foundry: passado o prazo, o efeito sai sozinho,
esteja ou não alguém em combate — adiantar oito horas de descanso encerra o
que durava uma hora e deixa de pé o que durava um mês. A ficha mostra quanto
falta ("4 dias", "2 horas") e esconde o botão de passar rodada no que não
conta por rodada. Permanente não vence sozinha — sai pelo ✕ na ficha, por
uma ação que a dissipe ou pelo fim do que a sustentava. Fichas, itens e ações
de antes seguem em rodadas, como estavam.

### Fim do combate
Rodadas e turnos só andam dentro de um combate, e "até o fim da cena" é, na
mesa, o fim da briga. Por isso, quando o combate é **encerrado**, acaba junto
tudo o que durava **uma cena ou menos** — em rodadas, em turnos ou até o fim
da cena:

- os efeitos aplicados (vindos de ação ou postos na ficha), com as condições
  que só eles marcavam;
- os encantamentos com essa duração nos itens;
- os itens ligados com duração em rodadas ou turnos (desligam);
- os equipamentos conjurados por esse prazo, na ficha ou no chão;
- as criaturas conjuradas e as áreas no mapa com esse prazo.

**Só de quem lutou naquele combate.** Pode haver combates ao mesmo tempo:
quem está em outro combate, ou fora de qualquer um, não perde nada. Quem
está em dois também não — os efeitos dele seguem contando no combate que
continua, e saem quando aquele acabar. Um combate que nem começou (rodada 0)
não encerra nada.

Fica como está o que não conta nada ("Em rodadas" sem número, como o vínculo
de sustentação) e o que dura horas, dias ou para sempre. O chat avisa o que
acabou e de quem.

### Caixa de rolagem
Antes de cada rolagem abre uma caixa para ajustar bônus, dados de melhoria e
a CD (ou o atributo de defesa do alvo). Com a economia de ações ligada, ela
mostra também **qual ação aquele uso gasta**, com o que resta de cada tipo, e
deixa trocar na hora — a troca vale só para aquele uso. Fichas **novas**
nascem com "sem caixa" ligado; quem quiser a caixa desmarca na ficha.

### Rolagem 2d6 fiel ao livro
- 2d6 + atributo + dados de melhoria; entram na soma os **2 maiores** dados.
- **Sucesso crítico**: os dois dados que entram são ambos **6**.
- **Falha crítica**: os dois dados que entram são ambos **1**.
- Níveis de dificuldade do livro (Muito Fácil 6 … Épica 17).
- Iniciativa do combate usa `2d6 + iniciativa`.

---

## Conteúdo (Livro de Regras)

Os compêndios de conteúdo (habilidades, magias, traços e equipamentos do
Livro de Regras) **não fazem parte deste sistema**. Eles serão distribuídos
em um **módulo separado**, instalável à parte. Assim o sistema fica enxuto e
o conteúdo pode ser atualizado de forma independente.

Enquanto o módulo não estiver disponível, você pode criar itens manualmente
pelas fichas — todos os tipos (habilidade, magia, traço, equipamento, raça,
herança, vocação, carreira, organização) estão disponíveis na barra lateral
de Itens.

---

## Notas técnicas
- Foundry **V13 e V14**, verificado em **14.370** (Stable 12) e declarado até
  a geração 14. A única mudança quebrada dessa versão é o `deltaTime` do
  `CalendarData#onUpdateWorldTime`, que o sistema não usa: o que ele escuta é
  o gancho `updateWorldTime`, em quatro lugares (efeitos por tempo, criaturas
  e equipamentos conjurados, e áreas de duração em horas ou mais).
- **Áreas no V14.** O V14 apagou o documento *MeasuredTemplate* — foi a
  primeira vez que o Foundry tirou um tipo de documento do core — e o que era
  um template passou a ser uma **Region** da cena. `Scene#templates` ainda
  existe, mas só como atalho de compatibilidade: a cada leitura ele
  reconstrói um template para cada region, e cada reconstrução dessas cospe um
  aviso de API obsoleta no console (com uma aura no mapa isso virava
  enxurrada, porque a aura confere as áreas a cada passo do token).
  `module/helpers/areas.mjs` é o **único** lugar do sistema que fala com
  qualquer uma das duas APIs: ele grava, lê, move e apaga na coleção certa de
  cada geração, e entrega sempre a mesma geometria
  (`t, x, y, distance, direction, angle, width`) para o resto do sistema. O
  desenho da área enquanto ela é posicionada é nosso, em PIXI
  (`module/helpers/area-preview.mjs`), pela mesma conta de geometria que cria
  a área de verdade e que decide quem é atingido — assim o que aparece na tela
  é exatamente o que vai pegar. Ganhos de caminho: a aura agora é **movida**
  em vez de apagada e recriada a cada passo, e cone e linha passaram a ser
  testados como a forma que são, em vez de como um círculo.
- **Nada de API aposentada.** As classes que o V13 tirou do escopo global
  (`Dialog`, `FilePicker`, `CanvasAnimation`, `TextEditor`, `DragDrop`…) são
  alcançadas pelo namespace em que elas moram hoje, e não pelo global antigo:
  o global ainda funciona no V14, mas cospe um aviso no console a cada uso e
  some no V15/V16. `helpers/compat.mjs` é quem resolve isso num lugar só
  (`classeDeAnimacao`, `classeDeArquivos`, `dialogoAntigo`). O sistema também
  não usa nada do que o V14 removeu de vez — o helper `{{select}}` do
  Handlebars, os utilitários globais (`mergeObject`, `deepClone`, `randomID`…),
  `Math.clamped`, `game.template`, `Die`, `ActiveEffect#apply` — nem o
  `template.json`, porque os schemas vêm dos DataModels. As mensagens de chat
  gravam `whisper`/`blind` direto, que é o que o `ChatMessage.applyMode` do V14
  grava, em vez do `rollMode` que ele aposentou.
- **A posição de um token é a do documento, nunca a do desenho.** Durante um
  movimento o token desenhado fica animando por meio segundo, ainda no ponto
  de partida, enquanto o documento já está no destino. Quem pergunta ao
  desenho vê o token onde ele não está mais. Todo o sistema passa por
  `centroDeToken` (em `helpers/areas.mjs`), que lê o documento e usa a conta
  de centro do próprio Foundry (`TokenDocument#getCenterPoint`) — num grid
  hexagonal, o centro de um token grande não é "o canto mais meia largura".
- DataModels (`foundry.abstract.TypeDataModel`) para Ator e Item.
- Sheets em **ApplicationV2** (`foundry.applications.*`).
- Interface **somente em português (pt-BR)**.

Sistema não-oficial, feito pela comunidade, sem vínculo com os autores de
Ligeia.

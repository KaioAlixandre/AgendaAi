import { Link } from 'react-router-dom';
import { Brand } from '../components/AuthShell';
import QueueDemo from '../components/QueueDemo';
import { getToken } from '../lib/api';
import '../landing.css';

const FEATURES = [
  ['Encaixe', 'Chegou alguém sem celular? Você coloca o cliente na mesma fila em segundos.'],
  ['Resposta automática', 'Quem chama no WhatsApp recebe o link da fila. Com a barbearia fechada, recebe os horários.'],
  ['Pix que confirma sozinho', 'Conecte seu Mercado Pago e o atendimento fecha quando o cliente paga o QR Code.'],
  ['Produtos', 'Pomada, óleo e bebidas com controle de estoque, no balcão ou pela página da barbearia.'],
  ['Clientes', 'Histórico de visitas e de gastos de cada pessoa que passou pela cadeira.'],
  ['Relatórios', 'Faturamento, serviços mais vendidos e resultado por barbeiro, no período que você escolher.'],
];

const FAQ = [
  ['O cliente precisa instalar algum aplicativo?', 'Não. Ele abre o link da sua barbearia no navegador do celular, escolhe os serviços e entra na fila.'],
  ['Os avisos saem de qual número de WhatsApp?', 'Do número da sua barbearia. Você conecta o seu WhatsApp nas configurações do painel e pode editar o texto de cada mensagem.'],
  ['Funciona com hora marcada?', 'Não. O Filux organiza o atendimento por ordem de chegada, com estimativa de espera para cada cliente.'],
  ['O que os meus barbeiros conseguem ver?', 'Cada barbeiro tem o próprio acesso para tocar a fila e o caixa do dia. Relatórios, pagamentos, equipe e configurações ficam só com o dono.'],
];

export default function LandingPage() {
  // Quem já está logado vai direto; se a sessão venceu, o painel manda para o login.
  const loginPath = getToken('staff') ? '/painel' : '/painel/login';

  return (
    <div className="lp">
      <header className="lp-top">
        <div className="lp-wrap">
          <Brand />
          <nav aria-label="Principal">
            <Link className="lp-btn clear" to={loginPath}>Entrar</Link>
            <Link className="lp-btn light" to="/cadastrar"><span>Cadastrar<span className="lp-long"> barbearia</span></span></Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-wrap">
            <div className="lp-hero-text">
              <h1>Sua barbearia sem fila na porta</h1>
              <p>
                O cliente entra na fila pelo celular, espera onde quiser e recebe um WhatsApp quando a vez está
                chegando. Você só chama o próximo.
              </p>
              <Link className="lp-btn light lg" to="/cadastrar">Cadastrar minha barbearia</Link>
            </div>
            <QueueDemo />
          </div>
        </section>

        <section className="lp-wrap lp-start">
          <h2>Para começar a chamar clientes</h2>
          <ol>
            <li><h3>Cadastre a barbearia</h3><p>Nome, telefone e senha. Você já sai com o link da sua página.</p></li>
            <li><h3>Monte o seu balcão</h3><p>Coloque serviços com preço e duração, adicione os barbeiros e conecte o WhatsApp.</p></li>
            <li><h3>Abra a fila e divulgue o link</h3><p>No Instagram, no status ou na porta. Quem abrir vê a espera antes de sair de casa.</p></li>
          </ol>
        </section>

        <section className="lp-wrap lp-split">
          <div>
            <h2>Finalizou o corte, o caixa já sabe</h2>
            <p>
              Ao encerrar o atendimento você cobra em Pix, dinheiro ou cartão, e pode dividir o valor entre eles.
              No fim do dia, é só conferir a gaveta e fechar o caixa.
            </p>
          </div>
          <div className="lp-bill" role="img" aria-label="Exemplo de cobrança: corte 40 reais, barba 30, pomada 35. Total de 105 reais, 70 no Pix e 35 em dinheiro.">
            <p><span>Corte</span><span>R$ 40,00</span></p>
            <p><span>Barba</span><span>R$ 30,00</span></p>
            <p><span>Pomada modeladora</span><span>R$ 35,00</span></p>
            <p className="total"><span>Total</span><span>R$ 105,00</span></p>
            <p className="paid"><span>Pix</span><span>R$ 70,00</span></p>
            <p className="paid"><span>Dinheiro</span><span>R$ 35,00</span></p>
          </div>
        </section>

        <section className="lp-wrap lp-split flip">
          <div>
            <h2>A fila na TV da barbearia</h2>
            <p>
              Abra o modo TV em qualquer tela com navegador. Quem está sentado vê quem foi chamado, quem vem depois e
              quanto falta, sem perguntar no balcão.
            </p>
          </div>
          <div className="lp-tv" role="img" aria-label="Exemplo do modo TV: Marcos V. foi chamado por Zé Carlos. Próximos: Felipe S. e Carlos E.">
            <div>
              <small>Atendendo agora</small>
              <p className="now">Marcos V.<span>Chamado • Zé Carlos</span></p>
            </div>
            <div>
              <small>Próximos</small>
              <p><b>1º Felipe S.</b><span>~20 min</span></p>
              <p><b>2º Carlos E.</b><span>~50 min</span></p>
            </div>
          </div>
        </section>

        <section className="lp-wrap lp-more">
          <h2>O resto do dia também cabe no painel</h2>
          <dl>
            {FEATURES.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}
          </dl>
        </section>

        <section className="lp-wrap lp-faq">
          <h2>Perguntas de quem está no balcão</h2>
          <div>
            {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
          </div>
        </section>

        <section className="lp-end">
          <div className="lp-wrap">
            <h2>Abra sua fila hoje</h2>
            <Link className="lp-btn light lg" to="/cadastrar">Cadastrar minha barbearia</Link>
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <div className="lp-wrap">
          <Brand />
          <nav aria-label="Rodapé">
            <Link to={loginPath}>Entrar</Link>
            <Link to="/cadastrar">Cadastrar barbearia</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

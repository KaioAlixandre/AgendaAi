import type { Shop } from '@prisma/client';

export interface MessageProvider {
  /** Envia texto para o WhatsApp `phone` (só dígitos, com 55) usando a instância da barbearia. */
  send(shop: Shop, phone: string, text: string): Promise<void>;
}

/** Desenvolvimento: só imprime no terminal. */
export class ConsoleProvider implements MessageProvider {
  async send(shop: Shop, phone: string, text: string) {
    console.log(`\n[WhatsApp:${shop.slug}] -> ${phone}\n${text}\n`);
  }
}

/**
 * send-api (API própria). A implementação depende da documentação da API:
 * endpoint de envio, autenticação, formato do telefone e status da instância.
 */
export class SendApiProvider implements MessageProvider {
  async send(shop: Shop, _phone: string, _text: string) {
    if (!shop.sendapiUrl || !shop.sendapiToken) {
      throw new Error('Barbearia sem instância da send-api configurada');
    }
    throw new Error('SendApiProvider ainda não implementado (aguardando documentação da send-api)');
  }
}

export function createProvider(): MessageProvider {
  return process.env.MESSAGE_PROVIDER === 'sendapi' ? new SendApiProvider() : new ConsoleProvider();
}

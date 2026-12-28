import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// Credenciais de desenvolvimento (apenas para o banco local).
const DEV_PASSWORD = '123456';

async function main() {
  const hash = await bcrypt.hash(DEV_PASSWORD, 10);

  await prisma.superAdmin.upsert({
    where: { email: 'admin@agendaai.local' },
    update: {},
    create: { email: 'admin@agendaai.local', passwordHash: hash },
  });

  const shop = await prisma.shop.upsert({
    where: { slug: 'barbearia-demo' },
    update: {},
    create: {
      name: 'Barbearia do Zé',
      slug: 'barbearia-demo',
      primaryColor: '#b45309',
      queueOpen: true,
    },
  });

  const staff = [
    { name: 'Zé Carlos', phone: '5511900000001', role: 'owner' as const },
    { name: 'Rafael Souza', phone: '5511900000002', role: 'barber' as const },
    { name: 'Lucas Lima', phone: '5511900000003', role: 'barber' as const },
  ];
  for (const s of staff) {
    await prisma.staff.upsert({
      where: { shopId_phone: { shopId: shop.id, phone: s.phone } },
      update: {},
      create: { ...s, shopId: shop.id, passwordHash: hash },
    });
  }

  // Cliente de teste para entrar na fila e pedir produtos pela página da barbearia.
  await prisma.customer.upsert({
    where: { phone: '5511912345678' },
    update: {},
    create: { name: 'Cliente Teste', phone: '5511912345678', passwordHash: hash },
  });

  if ((await prisma.service.count({ where: { shopId: shop.id } })) === 0) {
    await prisma.service.createMany({
      data: [
        { shopId: shop.id, name: 'Corte', priceCents: 4000, durationMin: 30, sort: 1 },
        { shopId: shop.id, name: 'Barba', priceCents: 3000, durationMin: 20, sort: 2 },
        { shopId: shop.id, name: 'Corte + Barba', priceCents: 6500, durationMin: 50, sort: 3 },
        { shopId: shop.id, name: 'Sobrancelha', priceCents: 1500, durationMin: 10, sort: 4 },
        { shopId: shop.id, name: 'Pigmentação', priceCents: 5000, durationMin: 40, sort: 5 },
      ],
    });
  }

  if ((await prisma.product.count({ where: { shopId: shop.id } })) === 0) {
    await prisma.product.createMany({
      data: [
        { shopId: shop.id, name: 'Pomada modeladora', priceCents: 3500, stockQty: 8 },
        { shopId: shop.id, name: 'Óleo para barba', priceCents: 4500, stockQty: 3 },
        { shopId: shop.id, name: 'Refrigerante lata', priceCents: 600, stockQty: 24 },
        { shopId: shop.id, name: 'Água', priceCents: 400, stockQty: 30 },
      ],
    });
  }

  console.log('Seed ok. Senha de todos os usuários de teste:', DEV_PASSWORD);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

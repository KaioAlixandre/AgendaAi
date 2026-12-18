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
      name: 'Barbearia Demo',
      slug: 'barbearia-demo',
      primaryColor: '#b45309',
      queueOpen: true,
    },
  });

  const staff = [
    { name: 'Dono Demo', phone: '5511900000001', role: 'owner' as const },
    { name: 'Barbeiro Demo', phone: '5511900000002', role: 'barber' as const },
  ];
  for (const s of staff) {
    await prisma.staff.upsert({
      where: { shopId_phone: { shopId: shop.id, phone: s.phone } },
      update: {},
      create: { ...s, shopId: shop.id, passwordHash: hash },
    });
  }

  if ((await prisma.service.count({ where: { shopId: shop.id } })) === 0) {
    await prisma.service.createMany({
      data: [
        { shopId: shop.id, name: 'Corte', priceCents: 4000, durationMin: 30, sort: 1 },
        { shopId: shop.id, name: 'Barba', priceCents: 3000, durationMin: 20, sort: 2 },
        { shopId: shop.id, name: 'Sobrancelha', priceCents: 1500, durationMin: 10, sort: 3 },
      ],
    });
  }

  if ((await prisma.product.count({ where: { shopId: shop.id } })) === 0) {
    await prisma.product.createMany({
      data: [
        { shopId: shop.id, name: 'Pomada modeladora', priceCents: 3500, stockQty: 10 },
        { shopId: shop.id, name: 'Refrigerante', priceCents: 600, stockQty: 24 },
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

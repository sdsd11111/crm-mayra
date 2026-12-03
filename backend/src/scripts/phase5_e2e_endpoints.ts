/**
 * Prueba E2E de los endpoints nuevos (HTTP real).
 * Al final restaura cualquier dato que haya tocado.
 */
import 'dotenv/config';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma';
import { getObligationsForMonth } from '../utils/sriUtils';

const BASE = 'http://localhost:4000';

async function main() {
  const mayra = await prisma.user.findFirst({ where: { role: 'ADMIN_MAYRA' } });
  if (!mayra) throw new Error('No hay ADMIN_MAYRA');
  const token = jwt.sign(
    { id: mayra.id, username: mayra.username, role: mayra.role },
    process.env.JWT_SECRET || 'secret',
    { expiresIn: '1h' }
  );
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  console.log('1) GET /api/clients/calendar/pending-services');
  const res1 = await fetch(`${BASE}/api/clients/calendar/pending-services`, { headers });
  const d1: any = await res1.json();
  if (!res1.ok) throw new Error(d1.message || 'falló pending');
  console.log('   summary:', JSON.stringify(d1.data.summary));

  const item = d1.data.items.find((i: any) => i.priceCount === 0 && i.regimen === 'MENSUAL');
  if (!item) throw new Error('No encontré cliente de prueba con 0 precios');

  const original = await prisma.taxpayer.findUnique({
    where: { id: item.id },
    select: { servicePrices: true, razonSocial: true },
  });
  const settingBefore = await prisma.appSetting.findUnique({ where: { key: 'defaultTariff' } });

  try {
    console.log(`\n2) PUT /api/settings/tariff (prueba con IVA=5, IESS=10)`);
    const res2 = await fetch(`${BASE}/api/settings/tariff`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ prices: { IVA_MENSUAL: 5, IESS_MENSUAL: 10 } }),
    });
    console.log('   status:', res2.status, await res2.text());

    console.log(`\n3) POST /api/clients/apply-default-tariff → cliente #${item.id} (${original?.razonSocial})`);
    const res3 = await fetch(`${BASE}/api/clients/apply-default-tariff`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ taxpayerIds: [item.id] }),
    });
    const d3: any = await res3.json();
    console.log('   status:', res3.status, JSON.stringify(d3));

    const after = await prisma.taxpayer.findUnique({
      where: { id: item.id },
      select: { servicePrices: true },
    });
    console.log('   servicePrices luego:', after?.servicePrices);

    const preview = getObligationsForMonth(
      {
        id: item.id,
        razonSocial: item.razonSocial,
        ruc: item.ruc,
        regimen: item.regimen,
        checkDecla: true,
        checkIce: false,
        checkAnexo: false,
        checkIva: true,
        checkSalar: false,
        checkSut: false,
        checkIess: false,
        checkSupercias: false,
        checkPatente: false,
        servicePrices: after?.servicePrices,
      } as any,
      2027,
      1
    );
    const iva = preview.find((o) => o.code === 'IVA_MENSUAL');
    console.log('   IVA sugerido en enero 2027:', iva?.suggestedAmount);
  } finally {
    await prisma.taxpayer.update({
      where: { id: item.id },
      data: { servicePrices: original?.servicePrices ?? null },
    });
    if (settingBefore) {
      await prisma.appSetting.update({
        where: { key: 'defaultTariff' },
        data: { value: settingBefore.value },
      });
    } else {
      await prisma.appSetting.deleteMany({ where: { key: 'defaultTariff' } });
    }
    console.log('\n🧹 Datos de prueba restaurados.');
  }
}

main()
  .catch((e) => {
    console.error('❌', e.message || e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

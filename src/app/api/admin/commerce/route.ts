import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAdminUser } from '@/lib/auth';
import { getCommerceSettings } from '@/lib/commerce';
import {
  COMMERCE_SETTINGS_ID,
  VAT_MODES,
  type CommerceSettingsData,
  type VatMode,
} from '@/lib/commerce-types';

export const dynamic = 'force-dynamic';

const COMMERCE_ROLES = ['SUPER_ADMIN'];

async function requireSuperAdmin() {
  const user = await getAdminUser();
  return user && COMMERCE_ROLES.includes(user.role) ? user : null;
}

function normalize(body: any): CommerceSettingsData | { error: string } {
  if (!body || !VAT_MODES.includes(body.vatMode as VatMode)) {
    return { error: 'Mode de TVA invalide' };
  }
  const vatMode = body.vatMode as VatMode;
  let globalVatRate: number | null = null;
  if (vatMode === 'GLOBAL') {
    const raw = typeof body.globalVatRate === 'string' ? body.globalVatRate.replace(',', '.') : body.globalVatRate;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      return { error: 'Le taux de TVA global doit être compris entre 0 et 100' };
    }
    globalVatRate = Math.round(parsed * 100) / 100;
  }
  return {
    freeShippingEnabled: body.freeShippingEnabled === true,
    vatMode,
    globalVatRate,
  };
}

export async function GET() {
  const user = await requireSuperAdmin();
  if (!user) return NextResponse.json({ error: 'Accès non autorisé' }, { status: 403 });

  let tableReady = true;
  try {
    await prisma.commerceSetting.findFirst({ select: { id: true } });
  } catch {
    tableReady = false;
  }

  return NextResponse.json({ settings: await getCommerceSettings(), tableReady });
}

export async function PUT(request: Request) {
  const user = await requireSuperAdmin();
  if (!user) return NextResponse.json({ error: 'Accès non autorisé' }, { status: 403 });

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Requête invalide' }, { status: 400 });
  }

  const data = normalize(body);
  if ('error' in data) return NextResponse.json({ error: data.error }, { status: 400 });

  try {
    await prisma.commerceSetting.upsert({
      where: { id: COMMERCE_SETTINGS_ID },
      update: data,
      create: { id: COMMERCE_SETTINGS_ID, ...data },
    });
  } catch (error: any) {
    console.error('[commerce] enregistrement impossible:', error?.message || error);
    return NextResponse.json(
      { error: 'Enregistrement impossible. Appliquez la migration « commerce_setting » (npx prisma migrate deploy).' },
      { status: 500 }
    );
  }

  await prisma.auditLog
    .create({
      data: {
        userId: user.id,
        action: 'COMMERCE_SETTINGS_UPDATED',
        resourceType: 'CommerceSetting',
        resourceId: COMMERCE_SETTINGS_ID,
        details: JSON.stringify(data),
      },
    })
    .catch(() => undefined);

  return NextResponse.json({ success: true, settings: await getCommerceSettings() });
}

import { NextResponse } from 'next/server';
import { getCommerceSettings } from '@/lib/commerce';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(await getCommerceSettings());
}
